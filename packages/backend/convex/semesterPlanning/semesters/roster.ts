import { osloToday } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalMutation } from "../../_generated/server";
import { withStudyYear } from "../../engagement/audience";
import { GRADUATE_WINDOW_MS } from "../../engagement/queries";

const ROSTER_BATCH = 500;

export const startRosterSnapshots = internalMutation({
	args: { now: v.optional(v.number()) },
	returns: v.object({ started: v.array(v.id("semesters")) }),
	handler: async (ctx, { now }) => {
		const at = now ?? Date.now();
		const today = osloToday(at);
		const open = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.collect();
		const due = open.filter(
			(semester) =>
				semester.rosterSnapshotAt === undefined &&
				semester.firstDate !== undefined &&
				semester.firstDate <= today,
		);
		await Promise.all(
			due.map((semester) =>
				ctx.scheduler.runAfter(0, internal.semesterPlanning.semesters.roster.writeRosterBatch, {
					semesterId: semester._id,
					now: at,
				}),
			),
		);
		return { started: due.map((semester) => semester._id) };
	},
});

export const writeRosterBatch = internalMutation({
	args: { semesterId: v.id("semesters"), now: v.number(), cursor: v.optional(v.string()) },
	returns: v.object({ finished: v.boolean() }),
	handler: async (ctx, { semesterId, now, cursor }) => {
		const semester = await ctx.db.get(semesterId);
		if (!semester || semester.rosterSnapshotAt !== undefined) return { finished: true };

		const page = await ctx.db
			.query("students")
			.paginate({ numItems: ROSTER_BATCH, cursor: cursor ?? null });
		const active = page.page.filter(
			(student) =>
				student.graduatedAt === undefined || student.graduatedAt > now - GRADUATE_WINDOW_MS,
		);
		await Promise.all(
			withStudyYear(active, now).map(async (student) => {
				const existing = await ctx.db
					.query("semesterStudentRosters")
					.withIndex("by_semesterId_and_studentId", (q) =>
						q.eq("semesterId", semesterId).eq("studentId", student._id),
					)
					.first();
				if (existing) return;
				await ctx.db.insert("semesterStudentRosters", {
					semesterId,
					studentId: student._id,
					studyProgram: student.studyProgram,
					degree: student.degree,
					year: student.year,
				});
			}),
		);

		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.semesterPlanning.semesters.roster.writeRosterBatch, {
				semesterId,
				now,
				cursor: page.continueCursor,
			});
			return { finished: false };
		}
		await ctx.db.patch(semesterId, { rosterSnapshotAt: now });
		return { finished: true };
	},
});
