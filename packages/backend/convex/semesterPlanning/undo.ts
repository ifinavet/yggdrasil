import { semesterName } from "@workspace/shared/semester/labels";
import { ConvexError } from "convex/values";
import { type Deletion, deletedRows, type KindRules, requireDeletedRow } from "../deletions/rules";
import type { MutationCtx } from "../functions";
import { requireSemesterPlanner } from "./access";
import { relinkDraftEvent, requireDraftEventRelinkable } from "./events";
import { isEventPlanned } from "./planEvents/helper";
import { findSemester, refuseIfSemesterClosed, requireSemester } from "./semesters/helper";
import { clearStudentSnapshots } from "./semesters/studentSnapshots";

const requireRightToUndo = (ctx: MutationCtx) => requireSemesterPlanner(ctx);

async function requireApplicationStillWanted(ctx: MutationCtx, deletion: Deletion) {
	const { semesterId, submissionId } = await requireDeletedRow(
		ctx,
		deletion,
		"companyApplications",
	);
	await requireSemester(ctx, semesterId);
	if (submissionId === undefined) return;
	const received = await ctx.db
		.query("companyApplications")
		.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
		.first();
	if (received) throw new ConvexError("Bedriften har sendt søknaden på nytt i mellomtiden.");
}

async function requireRoomInPlan(ctx: MutationCtx, deletion: Deletion) {
	const { semesterId, eventId } = await requireDeletedRow(ctx, deletion, "semesterPlanEvents");
	refuseIfSemesterClosed(await requireSemester(ctx, semesterId));
	if (!(await ctx.db.get(eventId))) throw new ConvexError("Arrangementet ble ikke funnet.");
	if (await isEventPlanned(ctx, eventId)) {
		throw new ConvexError("Arrangementet er allerede i en semesterplan.");
	}
}

async function requireTermWithoutSemester(ctx: MutationCtx, deletion: Deletion) {
	const { year, term } = await requireDeletedRow(ctx, deletion, "semesters");
	if (await findSemester(ctx, year, term)) {
		throw new ConvexError(
			`Det er opprettet et nytt semester for ${semesterName(term, year, { inSentence: true })} i mellomtiden.`,
		);
	}
	const planEvents = await deletedRows(ctx, deletion, "semesterPlanEvents");
	const planned = await Promise.all(planEvents.map(({ eventId }) => isEventPlanned(ctx, eventId)));
	if (planned.includes(true)) {
		throw new ConvexError(
			"Et arrangement fra semesteret er lagt i en annen semesterplan i mellomtiden.",
		);
	}
}

export const companyApplicationRules: KindRules = {
	requireRightToUndo,
	requireRestorable: requireApplicationStillWanted,
};

export const planEventRules: KindRules = {
	requireRightToUndo,
	requireRestorable: requireRoomInPlan,
};

export const semesterRules: KindRules = {
	requireRightToUndo,
	requireRestorable: requireTermWithoutSemester,
	consequences: async (ctx, deletion) => {
		const [semester] = await deletedRows(ctx, deletion, "semesters");
		if (semester) await clearStudentSnapshots(ctx, semester._id);
	},
	afterRestore: async (ctx, deletion) => {
		const semester = await requireDeletedRow(ctx, deletion, "semesters");
		const snapshot = await ctx.db
			.query("semesterStudentSnapshots")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", semester._id))
			.first();
		if (snapshot) return;
		await ctx.db.patch(semester._id, {
			studentSnapshotAt: undefined,
			studentSnapshotProgress: undefined,
		});
	},
	restorableWithout: ["pendingCompanyApplications", "companyApplicationConfirmations"],
};

export const draftEventRules: KindRules = {
	requireRightToUndo,
	requireRestorable: requireDraftEventRelinkable,
	afterRestore: relinkDraftEvent,
};
