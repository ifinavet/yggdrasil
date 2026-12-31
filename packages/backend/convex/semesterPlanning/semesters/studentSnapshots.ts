import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import { getOsloDay, getSemesterPeriod } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { addStudyYear } from "../../engagement/audience";
import { GRADUATE_WINDOW_MS } from "../../engagement/queries";
import { internalMutation, type MutationCtx } from "../../functions";

const SNAPSHOT_BATCH_SIZE = 500;
const snapshots = internal.semesterPlanning.semesters.studentSnapshots;

export const startSnapshots = internalMutation({
	args: { now: v.optional(v.number()) },
	returns: v.object({ started: v.array(v.id("semesters")) }),
	handler: async (ctx, { now }) => {
		const snapshotTime = now ?? Date.now();
		const today = getOsloDay(snapshotTime);
		const openSemesters = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.take(2 * (MAX_SEMESTER_YEAR - MIN_SEMESTER_YEAR + 1));
		const startedIds = openSemesters
			.filter(
				(semester) =>
					semester.studentSnapshotAt === undefined &&
					getSemesterPeriod(semester).firstDate <= today,
			)
			.map(({ _id }) => _id);
		await Promise.all(
			startedIds.map((semesterId) =>
				ctx.scheduler.runAfter(0, snapshots.writeSnapshotBatch, { semesterId, now: snapshotTime }),
			),
		);
		return { started: startedIds };
	},
});

export const writeSnapshotBatch = internalMutation({
	args: { semesterId: v.id("semesters"), now: v.number() },
	returns: v.object({ finished: v.boolean() }),
	handler: async (ctx, { semesterId, now }) => {
		const semester = await ctx.db.get(semesterId);
		if (!semester || semester.studentSnapshotAt !== undefined) return { finished: true };

		const { at = now, cursor = null } = semester.studentSnapshotProgress ?? {};
		const page = await ctx.db.query("students").paginate({ numItems: SNAPSHOT_BATCH_SIZE, cursor });
		const active = page.page.filter(
			(student) =>
				student.graduatedAt === undefined || student.graduatedAt > at - GRADUATE_WINDOW_MS,
		);
		await Promise.all(
			addStudyYear(active, at).map(({ _id, studyProgram, degree, year }) =>
				ctx.db.insert("semesterStudentSnapshots", {
					semesterId,
					studentId: _id,
					studyProgram,
					degree,
					year,
				}),
			),
		);

		if (!page.isDone) {
			await ctx.db.patch(semesterId, {
				studentSnapshotProgress: { at, cursor: page.continueCursor },
			});
			await ctx.scheduler.runAfter(0, snapshots.writeSnapshotBatch, { semesterId, now: at });
			return { finished: false };
		}
		await ctx.db.patch(semesterId, { studentSnapshotAt: at, studentSnapshotProgress: undefined });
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
