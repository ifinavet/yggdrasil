import { isDecisionLocked } from "@workspace/shared/admissions";
import { v } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { getCurrentUserOrThrow } from "../auth/currentUser";
import { type QueryCtx, query } from "../functions";
import { EMAIL_DELIVERY_FAILURE_STATUSES } from "../lib/emailDelivery";
import { formatFullName } from "../users/names";
import { listGroups } from "../users/organization/groups";
import { findOfferedGroup } from "../users/organization/membership";
import { listActiveOperations } from "./delivery/workflow";
import { canWithdraw, isAcceptingApplications, MAX_APPLICATIONS } from "./rules";

export function findCurrentPeriod(ctx: QueryCtx) {
	return ctx.db
		.query("admissionPeriods")
		.withIndex("by_deletedAt", (q) => q.eq("deletedAt", undefined))
		.unique();
}

export function findApplication(
	ctx: QueryCtx,
	periodId: Id<"admissionPeriods">,
	userId: Id<"users">,
) {
	return ctx.db
		.query("admissionApplications")
		.withIndex("by_periodId_and_userId", (q) => q.eq("periodId", periodId).eq("userId", userId))
		.unique();
}

export function listSubmittedApplications(
	ctx: QueryCtx,
	periodId: Id<"admissionPeriods">,
	limit = MAX_APPLICATIONS,
) {
	return ctx.db
		.query("admissionApplications")
		.withIndex("by_periodId_and_status", (q) =>
			q.eq("periodId", periodId).eq("status", "submitted"),
		)
		.take(limit);
}

export async function loadCancellationRecipients(
	ctx: QueryCtx,
	interviews: Doc<"admissionInterviews">[],
) {
	const recipients = new Map<Id<"admissionApplications">, string>();
	await Promise.all(
		interviews
			.filter((row) => row.publishedAt !== undefined)
			.map(async ({ applicationId }) => {
				const application = await ctx.db.get(applicationId);
				const user = application && (await ctx.db.get(application.userId));
				if (user?.email && !user.deleted) recipients.set(applicationId, user.email);
			}),
	);
	return recipients;
}

export function buildReviewFingerprint(
	applications: Doc<"admissionApplications">[],
	interviews: Doc<"admissionInterviews">[],
	recipients: ReadonlyMap<Id<"admissionApplications">, string>,
) {
	const sortById = <T extends { _id: string }>(rows: readonly T[]) =>
		[...rows].sort((a, b) => a._id.localeCompare(b._id));
	return JSON.stringify([
		sortById(applications).map((application) => [
			application._id,
			application.userId,
			application.revision,
			application.decision,
			application.decisionSentAt,
			application.offerStatus,
		]),
		sortById(interviews).map((row) => [
			row._id,
			row.applicationId,
			row.revision,
			row.startAt,
			row.publishedAt,
			recipients.get(row.applicationId),
		]),
	]);
}

export function listScheduledInterviews(
	ctx: QueryCtx,
	periodId: Id<"admissionPeriods">,
	limit = MAX_APPLICATIONS,
) {
	return ctx.db
		.query("admissionInterviews")
		.withIndex("by_periodId_and_status", (q) =>
			q.eq("periodId", periodId).eq("status", "scheduled"),
		)
		.take(limit);
}

export function findCurrentInterview(ctx: QueryCtx, applicationId: Id<"admissionApplications">) {
	return ctx.db
		.query("admissionInterviews")
		.withIndex("by_applicationId_and_superseded", (q) =>
			q.eq("applicationId", applicationId).eq("superseded", undefined),
		)
		.unique();
}

export async function listApplicationInterviews(
	ctx: QueryCtx,
	applicationIds: Id<"admissionApplications">[],
) {
	const interviews = await Promise.all(applicationIds.map((id) => findCurrentInterview(ctx, id)));
	return interviews.filter((row) => row !== null);
}

async function buildApplicantView(ctx: QueryCtx, application: Doc<"admissionApplications">) {
	const interview = await findCurrentInterview(ctx, application._id);
	return {
		readOnly: isDecisionLocked(application) || application.offerStatus === "expired",
		...pick(application, [
			"_id",
			"status",
			"revision",
			"about",
			"motivation",
			"group",
			"availability",
		]),
		canWithdraw: canWithdraw(application),
		decision: application.decisionSentAt ? application.decision : "pending",
		decisionSentAt: application.decisionSentAt,
		offerGroup:
			application.decisionSentAt && application.decision === "accepted"
				? await findOfferedGroup(ctx, application)
				: undefined,
		offerStatus: application.decisionSentAt ? application.offerStatus : "none",
		offerDeadline: application.decisionSentAt ? application.offerDeadline : undefined,
		interviewStatus:
			interview?.status === "cancelled" || interview?.publishedAt ? interview.status : null,
		interview:
			interview?.status === "scheduled" && interview.publishedAt
				? { startAt: interview.startAt, endAt: interview.endAt, room: interview.room }
				: null,
	};
}

export const applicationContext = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const period = await findCurrentPeriod(ctx);
		if (!period || period.status === "closing") return null;
		const application = await findApplication(ctx, period._id, user._id);
		return {
			period: pick(period, [
				"_id",
				"title",
				"hidden",
				"applicationStartAt",
				"applicationEndAt",
				"interviewStartAt",
				"interviewEndAt",
				"retentionAt",
				"timezone",
				"dayStart",
				"dayEnd",
			]),
			isOpen: isAcceptingApplications(period, now),
			application: application ? await buildApplicantView(ctx, application) : null,
		};
	},
});

export const openApplicationWindow = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const period = await findCurrentPeriod(ctx);
		if (period?.hidden !== false || !isAcceptingApplications(period, now)) return null;
		return pick(period, ["applicationStartAt", "applicationEndAt"]);
	},
});

export const availableGroups = query({
	args: {},
	handler: async (ctx) => {
		await getCurrentUserOrThrow(ctx);
		const groups = await listGroups(ctx);
		return groups.map(({ _id, name }) => ({ _id, name }));
	},
});

export const adminOverview = query({
	args: { periodId: v.optional(v.id("admissionPeriods")) },
	handler: async (ctx, { periodId }) => {
		await requireRole(ctx, adminRoles);
		const period = periodId ? await ctx.db.get(periodId) : await findCurrentPeriod(ctx);
		if (!period || period.deletedAt !== undefined) return null;
		const operations = (await listActiveOperations(ctx, period._id)).filter(
			(job) => job.state === "inProgress" || job.state === "failed",
		);
		const unresolvedDeliveries = (
			await Promise.all(
				EMAIL_DELIVERY_FAILURE_STATUSES.map((status) =>
					ctx.db
						.query("admissionDeliveries")
						.withIndex("by_periodId_and_status", (q) =>
							q.eq("periodId", period._id).eq("status", status),
						)
						.take(MAX_APPLICATIONS),
				),
			)
		)
			.flat()
			.map(({ _id, applicationId, kind, status, error }) => ({
				_id,
				applicationId,
				kind,
				status,
				error,
			}));
		const semester = period.semesterId ? await ctx.db.get(period.semesterId) : null;
		if (period.status === "closing")
			return {
				period,
				semester,
				closeReview: buildReviewFingerprint([], [], new Map()),
				candidates: [],
				interviews: [],
				interviewers: [],
				jobs: operations,
				deliveryIssues: [],
			};
		const applications = await listSubmittedApplications(ctx, period._id);
		const groups = await listGroups(ctx);
		const groupNames = new Map(groups.map((group) => [group._id, group.name]));
		const allInterviews = await listApplicationInterviews(
			ctx,
			applications.map((application) => application._id),
		);
		const interviewsByApplication = new Map(
			allInterviews
				.filter((row) => row.status !== "discarded")
				.map((row) => [row.applicationId, row]),
		);
		const candidates = await Promise.all(
			applications.map(async (application) => {
				const user = await ctx.db.get(application.userId);
				const interview = interviewsByApplication.get(application._id);
				let groupName = "";
				if (application.group === "unsure") groupName = "Usikker ennå";
				else if (application.group)
					groupName = groupNames.get(application.group) ?? "Arbeidsgruppen finnes ikke lenger";
				return {
					...application,
					reviewedGroup: await findOfferedGroup(ctx, application),
					groupId: application.group === "unsure" ? undefined : application.group,
					group: groupName,
					name: user ? formatFullName(user) : "",
					program: application.studentProfile?.studyProgram ?? "",
					year: application.studentProfile?.year ?? 0,
					image: user?.image ?? "",
					email: user?.deleted ? undefined : user?.email,
					interviewStatus: interview?.status ?? null,
					interview: interview?.status === "scheduled" ? interview : null,
				};
			}),
		);

		const interviewers = await Promise.all(
			period.interviewers.map(async (selection) => {
				const user = await ctx.db.get(selection.userId);
				return {
					id: selection.userId,
					name: user ? formatFullName(user) : "",
					email: user?.email ?? "",
					image: user?.image ?? "",
					calendars: selection.selectedCalendarIds,
				};
			}),
		);
		const interviews = allInterviews.filter((row) => row.status === "scheduled");
		return {
			period,
			semester,
			closeReview: buildReviewFingerprint(
				applications,
				interviews,
				await loadCancellationRecipients(ctx, interviews),
			),
			candidates,
			interviews,
			interviewers,
			jobs: operations,
			deliveryIssues: unresolvedDeliveries,
		};
	},
});

export const candidateProgress = query({
	args: { applicationId: v.id("admissionApplications") },
	handler: async (ctx, { applicationId }) => {
		await requireRole(ctx, adminRoles);
		const application = await ctx.db.get(applicationId);
		if (application?.status !== "submitted") return null;
		const period = await ctx.db.get(application.periodId);
		if (!period || period.status === "closing") return null;
		const messages = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.order("desc")
			.take(20);
		const account = application.onboardingStartedAt
			? await ctx.db
					.query("memberAccounts")
					.withIndex("by_userId", (q) => q.eq("userId", application.userId))
					.unique()
			: null;
		return {
			messages: messages.map((message) =>
				pick(message, ["_id", "_creationTime", "kind", "status", "error"]),
			),
			account:
				account && account.workspaceEmail === application.reviewedWorkspaceEmail
					? {
							stage: account.stage,
							welcomeSentAt: account.welcomeSentAt,
							failed: Boolean(account.lastError),
						}
					: null,
		};
	},
});
