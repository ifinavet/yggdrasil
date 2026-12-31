import { formatSemesterName } from "@workspace/shared/semester/labels";
import { ConvexError } from "convex/values";
import {
	type Deletion,
	type KindRules,
	loadDeletedRows,
	requireDeletedRow,
} from "../deletions/rules";
import type { MutationCtx } from "../functions";
import { requireSemesterPlanner } from "./access";
import { relinkDraftEvent, requireRelinkableEvent } from "./events";
import { isEventPlanned } from "./planEvents/helper";
import { findSemester, requireEditableSemester, requireSemester } from "./semesters/helper";
import { clearStudentSnapshots } from "./semesters/studentSnapshots";

const requireUndoAccess = (ctx: MutationCtx) => requireSemesterPlanner(ctx);

async function requireRestorableApplication(ctx: MutationCtx, deletion: Deletion) {
	const { semesterId, submissionId } = await requireDeletedRow(
		ctx,
		deletion,
		"companyApplications",
	);
	await requireSemester(ctx, semesterId);
	if (submissionId === undefined) return;
	const resubmittedApplication = await ctx.db
		.query("companyApplications")
		.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
		.first();
	if (resubmittedApplication)
		throw new ConvexError("Bedriften har sendt søknaden på nytt i mellomtiden.");
}

async function requireRoomInPlan(ctx: MutationCtx, deletion: Deletion) {
	const { semesterId, eventId } = await requireDeletedRow(ctx, deletion, "semesterPlanEvents");
	requireEditableSemester(await requireSemester(ctx, semesterId));
	if (!(await ctx.db.get(eventId))) throw new ConvexError("Arrangementet ble ikke funnet.");
	if (await isEventPlanned(ctx, eventId)) {
		throw new ConvexError("Arrangementet er allerede i en semesterplan.");
	}
}

async function requireTermWithoutSemester(ctx: MutationCtx, deletion: Deletion) {
	const { year, term } = await requireDeletedRow(ctx, deletion, "semesters");
	if (await findSemester(ctx, year, term)) {
		throw new ConvexError(
			`Det er opprettet et nytt semester for ${formatSemesterName(term, year, { inSentence: true })} i mellomtiden.`,
		);
	}
}

export const companyApplicationRules: KindRules = {
	requireUndoAccess,
	requireRestorable: requireRestorableApplication,
};

export const planEventRules: KindRules = {
	requireUndoAccess,
	requireRestorable: requireRoomInPlan,
};

export const semesterRules: KindRules = {
	requireUndoAccess,
	requireRestorable: requireTermWithoutSemester,
	consequences: async (ctx, deletion) => {
		const [semester] = await loadDeletedRows(ctx, deletion, "semesters");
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
	optionalTables: ["pendingCompanyApplications", "companyApplicationConfirmations"],
};

export const draftEventRules: KindRules = {
	requireUndoAccess,
	requireRestorable: requireRelinkableEvent,
	afterRestore: relinkDraftEvent,
};
