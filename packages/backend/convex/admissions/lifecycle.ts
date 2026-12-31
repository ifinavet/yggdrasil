import { countCloseBlockers } from "@workspace/shared/admissions";
import { ConvexError } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { workflow } from "../lib/workflow";
import { saveAdmissionCounts } from "./counts";
import { listActiveOperations, readOperation, startDelivery } from "./delivery/workflow";
import { notifyClosed, summarizeOffers } from "./notices";
import {
	buildReviewFingerprint,
	listScheduledInterviews,
	listSubmittedApplications,
	loadCancellationRecipients,
} from "./queries";

export async function beginClose(
	ctx: MutationCtx,
	period: Doc<"admissionPeriods">,
	isForced: boolean,
	key: string,
	expectedCounts?: ReturnType<typeof countCloseBlockers>,
	expectedReview?: string,
) {
	const applications = await listSubmittedApplications(ctx, period._id);
	const interviews = await listScheduledInterviews(ctx, period._id);
	const now = Date.now();
	const counts = countCloseBlockers(applications, interviews, now);
	const { undecided, futureInterviews, unsentDecisions } = counts;
	const pendingOffers = applications.filter((application) => application.offerStatus === "pending");
	if (
		!isForced &&
		(undecided || pendingOffers.length || futureInterviews || unsentDecisions) &&
		now < period.retentionAt
	)
		throw new ConvexError(
			`Før du lukker, avklar ${undecided} uten vedtak, ${pendingOffers.length} ventende tilbud, ${futureInterviews} intervjuer og ${unsentDecisions} usendte beslutninger.`,
		);
	if (
		now < period.retentionAt &&
		Object.entries(counts).some(
			([key, value]) => value !== (expectedCounts?.[key as keyof typeof counts] ?? 0),
		)
	)
		throw new ConvexError(
			"Antallet er endret. Last inn siden på nytt, kontroller kandidatene og bekreft på nytt.",
		);
	const recipients = await loadCancellationRecipients(ctx, interviews);
	const isReviewConfirmed =
		expectedReview === buildReviewFingerprint(applications, interviews, recipients);
	if (now < period.retentionAt && !isReviewConfirmed)
		throw new ConvexError("Opptaket er endret. Kontroller kandidatene og bekreft på nytt.");
	const publishing = await listActivePublishInterviewIds(ctx, period._id, true);
	await Promise.all(
		pendingOffers.map((application) =>
			ctx.db.patch(application._id, { offerStatus: "expired", revision: application.revision + 1 }),
		),
	);
	await Promise.all(
		interviews.map(async (interview) => {
			const revision = interview.revision + 1;
			await ctx.db.patch(interview._id, { status: "cancelled", revision, publishedAt: undefined });
			const recipient =
				isReviewConfirmed && interview.publishedAt && interview.startAt > now
					? recipients.get(interview.applicationId)
					: undefined;
			if (interview.publishedAt || interview.calendarEventId || publishing.has(interview._id))
				await startDelivery(ctx, {
					kind: "cancel_interview",
					periodId: period._id,
					applicationId: interview.applicationId,
					interviewId: interview._id,
					revision,
					idempotencyKey: `${key}:cancel:${interview._id}`,
					dueAt: now,
					notifyApplicant: recipient !== undefined,
					recipient,
					silent: !isReviewConfirmed,
				});
		}),
	);
	await saveAdmissionCounts(ctx, period, applications);
	const closeSummary = await summarizeOffers(ctx, period._id, applications);
	const closing = {
		...period,
		closeSummary,
		status: "closing" as const,
		revision: period.revision + 1,
	};
	await ctx.db.patch(period._id, {
		status: closing.status,
		revision: closing.revision,
		closeSummary,
	});
	await finishClose(ctx, closing);
}

export async function purgeBatch(ctx: MutationCtx, periodId: Id<"admissionPeriods">) {
	const queries = [
		ctx.db.query("admissionDeliveries").withIndex("by_periodId", (q) => q.eq("periodId", periodId)),
		ctx.db
			.query("admissionInterviews")
			.withIndex("by_periodId_and_status", (q) => q.eq("periodId", periodId)),
		ctx.db
			.query("admissionApplications")
			.withIndex("by_periodId_and_status", (q) => q.eq("periodId", periodId)),
		ctx.db.query("admissionWorkflows").withIndex("by_periodId", (q) => q.eq("periodId", periodId)),
	];
	for (const query of queries) {
		const rows = await query.take(80);
		await Promise.all(
			rows.map(async (row) => {
				await ctx.db.delete(row._id);
				if ("workflowId" in row) {
					if ((await workflow.status(ctx, row.workflowId)).type === "inProgress")
						await workflow.cancel(ctx, row.workflowId);
					else await workflow.cleanup(ctx, row.workflowId);
				}
			}),
		);
		if (rows.length === 80) {
			await ctx.scheduler.runAfter(0, internal.admissions.internal.purgeBatch, { periodId });
			return false;
		}
	}
	const period = await ctx.db.get(periodId);
	if (!period || period.deletedAt !== undefined) return true;
	await ctx.db.patch(periodId, {
		deletedAt: Date.now(),
		hidden: true,
		roundHistory: [],
		slackManagedMemberIds: undefined,
	});
	await notifyClosed(ctx, period);
	return true;
}

export async function finishClose(ctx: MutationCtx, period: Doc<"admissionPeriods">) {
	if (period.deletedAt !== undefined) return true;
	const operations = await listActiveOperations(ctx, period._id);
	const isExpired = Date.now() >= period.retentionAt;
	const cleanupKinds = new Set([
		"cancel_interview",
		"publish",
		"offer_declined",
		"archive_channel",
	]);
	const requiredKinds = new Set(["cancel_interview", "archive_channel"]);
	if (
		!isExpired &&
		operations.some((job) => requiredKinds.has(job.kind) && job.state !== "success")
	)
		return false;
	if (
		operations.some(
			(job) =>
				job.state === "inProgress" && (cleanupKinds.has(job.kind) || job.dueAt <= Date.now()),
		)
	)
		return false;
	const archiveKey = `close-archive:${period._id}`;
	const archive = await ctx.db
		.query("admissionWorkflows")
		.withIndex("by_periodId_and_kind", (q) =>
			q.eq("periodId", period._id).eq("kind", "archive_channel"),
		)
		.first();
	if (!archive) {
		await startDelivery(ctx, {
			kind: "archive_channel",
			periodId: period._id,
			revision: period.revision,
			idempotencyKey: archiveKey,
			dueAt: Date.now(),
		});
		return false;
	}
	if (!isExpired && (await readOperation(ctx, archive)).state !== "success") return false;
	await purgeBatch(ctx, period._id);
	return true;
}

export async function listActivePublishInterviewIds(
	ctx: MutationCtx,
	periodId: Id<"admissionPeriods">,
	isFailedIncluded = false,
) {
	const operations = await listActiveOperations(ctx, periodId);
	return new Set(
		operations
			.filter(
				(job) =>
					job.kind === "publish" &&
					(job.state === "inProgress" || (isFailedIncluded && job.state === "failed")),
			)
			.flatMap((job) => (job.interviewId ? [job.interviewId] : [])),
	);
}
