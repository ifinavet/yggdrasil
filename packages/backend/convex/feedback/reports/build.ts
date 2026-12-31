import { feedbackFieldsSchema } from "@workspace/shared/feedback";
import { addResponseToReport, createReportQuestions } from "@workspace/shared/feedback/report";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { calculateFeedbackRetention } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { getRegistrantStatistics } from "../../events/registrations/statistics";
import { formatReportReadyMessage, formatReportReadyText } from "../../events/slack/messages";
import { queueEventNotification } from "../../events/slack/state";
import { internalMutation, type MutationCtx, mutation } from "../../functions";
import { requireReportAccess } from "./access";
import { findCampaignReport, REPORT_CLOSED } from "./helpers";
import { anonymizeAnswers, createEventAnonymizer } from "./names";

const ANONYMIZE_BATCH = 50;

export async function prepareReport(ctx: MutationCtx, campaignId: Id<"feedbackCampaigns">) {
	const existing = await findCampaignReport(ctx, campaignId);
	if (existing) return existing._id;
	const campaign = await ctx.db.get(campaignId);
	if (campaign?.status !== "closed" || !campaign.formVersionId || campaign.retainedAt !== undefined)
		throw new ConvexError("Rapporten blir tilgjengelig når innsamlingen er avsluttet.");
	const formVersionId = campaign.formVersionId;
	const retentionAt =
		campaign.retentionAt ?? calculateFeedbackRetention(campaign.closedAt ?? campaign.closesAt);
	if (Date.now() >= retentionAt) throw new ConvexError(REPORT_CLOSED);
	const event = await ctx.db.get(campaign.eventId);
	if (!event) throw new ConvexError("Arrangementet finnes ikke.");
	const company = await ctx.db.get(event.hostingCompany);
	if (!company) throw new ConvexError("Bedriften finnes ikke.");
	const [logo, application, storedFields] = await Promise.all([
		ctx.db.get(company.logo),
		ctx.db
			.query("companyApplications")
			.withIndex("by_eventId", (index) => index.eq("eventId", event._id))
			.first(),
		ctx.db
			.query("formFields")
			.withIndex("by_formVersionId_and_order", (index) => index.eq("formVersionId", formVersionId))
			.take(41),
	]);
	const fields = feedbackFieldsSchema.safeParse(storedFields);
	if (!fields.success) throw new ConvexError("Skjemaversjonen er ugyldig.");
	const reportId = await ctx.db.insert("feedbackReports", {
		campaignId,
		eventId: event._id,
		eventTitle: event.title,
		eventStart: event.eventStart,
		companyName: company.name,
		companyLogoId: logo?.image,
		recipientEmail: application?.contact.email ?? "",
		status: "building",
		questions: createReportQuestions(fields.data),
		registrants: await getRegistrantStatistics(ctx, event._id),
		totalResponses: 0,
		buildCursor: null,
		revision: 0,
		retentionAt,
	});
	await ctx.scheduler.runAfter(0, internal.feedback.reports.build.buildReportBatch, {
		reportId,
		cursor: null,
	});
	await ctx.scheduler.runAt(retentionAt, internal.feedback.reports.build.expireReport, {
		reportId,
	});
	return reportId;
}

export const prepare = mutation({
	args: { campaignId: v.id("feedbackCampaigns") },
	handler: async (ctx, { campaignId }) => {
		const campaign = await ctx.db.get(campaignId);
		if (!campaign) throw new ConvexError("Innsamlingen finnes ikke.");
		await requireReportAccess(ctx);
		return prepareReport(ctx, campaignId);
	},
});

async function notifyReportReady(
	ctx: MutationCtx,
	report: Doc<"feedbackReports">,
	totalResponses: number,
) {
	await queueEventNotification(
		ctx,
		report.eventId,
		`report-ready:${report._id}`,
		formatReportReadyText(totalResponses),
	);
	if (totalResponses > 0) {
		await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, {
			channel: SYSTEM_ALERTS_CHANNEL,
			clientMsgId: `feedback-report-${report._id}`,
			text: formatReportReadyMessage({
				_id: report.eventId,
				title: report.eventTitle,
			}),
		});
	}
}

export const buildReportBatch = internalMutation({
	args: { reportId: v.id("feedbackReports"), cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { reportId, cursor }) => {
		const report = await ctx.db.get(reportId);
		if (report?.status !== "building" || report.buildCursor !== cursor) return;
		if (Date.now() >= report.retentionAt) return;
		const responses = await ctx.db
			.query("formResponses")
			.withIndex("by_campaignId", (index) => index.eq("campaignId", report.campaignId))
			.paginate({ cursor, numItems: 25, maximumBytesRead: 1024 * 1024 });
		let totalResponses = report.totalResponses;
		for (const response of responses.page) {
			const textAnswers = addResponseToReport(report.questions, response.data);
			for (const answer of textAnswers)
				await ctx.db.insert("feedbackReportAnswers", {
					reportId,
					responseId: response._id,
					...answer,
					visible: true,
				});
			totalResponses += 1;
		}
		await ctx.db.patch(reportId, {
			questions: report.questions,
			totalResponses,
			buildCursor: responses.continueCursor,
			status: responses.isDone ? "draft" : "building",
			readyAt: responses.isDone ? Date.now() : undefined,
			followupFinishedAt: responses.isDone && totalResponses === 0 ? Date.now() : undefined,
		});
		if (responses.isDone) await notifyReportReady(ctx, report, totalResponses);
		if (!responses.isDone)
			await ctx.scheduler.runAfter(0, internal.feedback.reports.build.buildReportBatch, {
				reportId,
				cursor: responses.continueCursor,
			});
	},
});

export const prepareClosedReport = internalMutation({
	args: { campaignId: v.id("feedbackCampaigns") },
	handler: async (ctx, { campaignId }) => {
		await prepareReport(ctx, campaignId);
	},
});

const anonymizedTables = v.union(
	v.literal("feedbackReportAnswers"),
	v.literal("formResponses"),
	v.literal("feedbackInvites"),
);

const NEXT_ROWS = {
	feedbackReportAnswers: "formResponses",
	formResponses: "feedbackInvites",
	feedbackInvites: null,
} as const;

async function anonymizeReportAnswers(
	ctx: MutationCtx,
	{ _id: reportId, eventId }: Doc<"feedbackReports">,
	cursor: string | null,
) {
	const anonymize = await createEventAnonymizer(ctx, eventId);
	const answers = await ctx.db
		.query("feedbackReportAnswers")
		.withIndex("by_reportId", (index) => index.eq("reportId", reportId))
		.paginate({ cursor, numItems: ANONYMIZE_BATCH });
	for (const answer of answers.page)
		await ctx.db.patch(answer._id, { text: anonymize(answer.text) });
	return answers;
}

async function anonymizeResponses(
	ctx: MutationCtx,
	{ campaignId, eventId, questions }: Doc<"feedbackReports">,
	cursor: string | null,
) {
	const anonymize = await createEventAnonymizer(ctx, eventId);
	const responses = await ctx.db
		.query("formResponses")
		.withIndex("by_campaignId", (index) => index.eq("campaignId", campaignId))
		.paginate({ cursor, numItems: ANONYMIZE_BATCH });
	for (const { _id, data } of responses.page)
		await ctx.db.patch(_id, { data: anonymizeAnswers(data, questions, anonymize) });
	return responses;
}

async function anonymizeInvites(
	ctx: MutationCtx,
	{ campaignId }: Doc<"feedbackReports">,
	cursor: string | null,
) {
	const invites = await ctx.db
		.query("feedbackInvites")
		.withIndex("by_campaignId", (index) => index.eq("campaignId", campaignId))
		.paginate({ cursor, numItems: ANONYMIZE_BATCH });
	const retainedAt = Date.now();
	for (const invite of invites.page)
		await ctx.db.patch(invite._id, {
			userId: undefined,
			registrationId: undefined,
			retainedAt,
		});
	if (invites.isDone) await ctx.db.patch(campaignId, { retainedAt });
	return invites;
}

const ANONYMIZERS = {
	feedbackReportAnswers: anonymizeReportAnswers,
	formResponses: anonymizeResponses,
	feedbackInvites: anonymizeInvites,
};

async function closeReport(
	ctx: MutationCtx,
	{ _id: reportId, deliveryStatus }: Doc<"feedbackReports">,
) {
	await ctx.db.patch(reportId, {
		...(deliveryStatus !== "delivered" && { status: "revoked" as const }),
		tokenHash: undefined,
		recipientEmail: "",
		approvedBy: undefined,
	});
	const captures = await ctx.db
		.query("feedbackReportLocalEmails")
		.withIndex("by_reportId", (index) => index.eq("reportId", reportId))
		.collect();
	for (const capture of captures) await ctx.db.delete(capture._id);
}

export const expireReport = internalMutation({
	args: {
		reportId: v.id("feedbackReports"),
		rows: v.optional(anonymizedTables),
		cursor: v.optional(v.union(v.string(), v.null())),
	},
	handler: async (ctx, { reportId, rows, cursor = null }) => {
		const report = await ctx.db.get(reportId);
		if (!report || Date.now() < report.retentionAt) return;
		if (!rows) await closeReport(ctx, report);
		const current = rows ?? "feedbackReportAnswers";
		const page = await ANONYMIZERS[current](ctx, report, cursor);
		const next = page.isDone ? NEXT_ROWS[current] : current;
		if (next)
			await ctx.scheduler.runAfter(0, internal.feedback.reports.build.expireReport, {
				reportId,
				rows: next,
				cursor: page.isDone ? null : page.continueCursor,
			});
	},
});
