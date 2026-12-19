import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import { osloToday } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { addStudyYear } from "../../engagement/audience";
import { GRADUATE_WINDOW_MS } from "../../engagement/queries";

const SNAPSHOT_BATCH_SIZE = 500;
const snapshots = internal.semesterPlanning.semesters.studentSnapshots;

export const startSnapshots = internalMutation({
	args: { now: v.optional(v.number()) },
	returns: v.object({ started: v.array(v.id("semesters")) }),
	handler: async (ctx, { now }) => {
		const at = now ?? Date.now();
		const today = osloToday(at);
		const open = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.take(2 * (MAX_SEMESTER_YEAR - MIN_SEMESTER_YEAR + 1));
		const started = open
			.filter(
				({ studentSnapshotAt, firstDate }) =>
					studentSnapshotAt === undefined && firstDate !== undefined && firstDate <= today,
			)
			.map(({ _id }) => _id);
		await Promise.all(
			started.map((semesterId) =>
				ctx.scheduler.runAfter(0, snapshots.writeSnapshotBatch, { semesterId, now: at }),
			),
		);
		return { started };
	},
});

export const writeSnapshotBatch = internalMutation({
	args: { semesterId: v.id("semesters"), now: v.number(), cursor: v.optional(v.string()) },
	returns: v.object({ finished: v.boolean() }),
	handler: async (ctx, { semesterId, now, cursor }) => {
		const semester = await ctx.db.get(semesterId);
		if (!semester || semester.studentSnapshotAt !== undefined) return { finished: true };

		const page = await ctx.db
			.query("students")
			.paginate({ numItems: SNAPSHOT_BATCH_SIZE, cursor: cursor ?? null });
		const active = page.page.filter(
			(student) =>
				student.graduatedAt === undefined || student.graduatedAt > now - GRADUATE_WINDOW_MS,
		);
		await Promise.all(
			addStudyYear(active, now).map(async (student) => {
				const existing = await ctx.db
					.query("semesterStudentSnapshots")
					.withIndex("by_semesterId_and_studentId", (q) =>
						q.eq("semesterId", semesterId).eq("studentId", student._id),
					)
					.first();
				if (existing) return;
				await ctx.db.insert("semesterStudentSnapshots", {
					semesterId,
					studentId: student._id,
					studyProgram: student.studyProgram,
					degree: student.degree,
					year: student.year,
				});
			}),
		);

		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, snapshots.writeSnapshotBatch, {
				semesterId,
				now,
				cursor: page.continueCursor,
			});
			return { finished: false };
		}
		await ctx.db.patch(semesterId, { studentSnapshotAt: now });
		return { finished: true };
	},
});

export async function clearStudentSnapshots(ctx: MutationCtx, semesterId: Id<"semesters">) {
	const rows = await ctx.db
		.query("semesterStudentSnapshots")
		.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
		.take(SNAPSHOT_BATCH_SIZE);
	await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
	if (rows.length === SNAPSHOT_BATCH_SIZE) {
		await ctx.scheduler.runAfter(0, snapshots.clearSnapshotBatch, { semesterId });
	}
}

export const clearSnapshotBatch = internalMutation({
	args: { semesterId: v.id("semesters") },
	returns: v.null(),
	handler: async (ctx, { semesterId }) => {
		if (!(await ctx.db.get(semesterId))) await clearStudentSnapshots(ctx, semesterId);
		return null;
	},
});
