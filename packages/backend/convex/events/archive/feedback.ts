import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { addResponseToReport, createReportQuestions } from "@workspace/shared/feedback/report";
import type { Infer } from "convex/values";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { findLatestCampaign } from "../../feedback/delivery/campaigns";
import { importedResponse } from "../../feedback/schema";
import type { MutationCtx } from "../../functions";

export const archivedAnswers = v.array(importedResponse.omit("campaignId"));

type ArchivedAnswers = Infer<typeof archivedAnswers>;

const WRITTEN_KEYS = new Set(
	defaultFeedbackFields.filter(({ type }) => type === "text").map(({ key }) => key),
);

async function hasOwnFeedback(ctx: MutationCtx, event: Doc<"events">) {
	const campaign = await findLatestCampaign(ctx, event._id);
	if (!campaign || campaign.status === "cancelled") return false;
	if (campaign.status !== "closed") return true;
	const response = await ctx.db
		.query("formResponses")
		.withIndex("by_campaignId", (q) => q.eq("campaignId", campaign._id))
		.first();
	return response !== null;
}

export async function insertArchivedFeedback(
	ctx: MutationCtx,
	event: Doc<"events">,
	feedback: { key: string; answers: ArchivedAnswers; respondents?: number },
) {
	const { key, answers, respondents = answers.length } = feedback;
	if (answers.length === 0 || (await hasOwnFeedback(ctx, event))) return false;
	const { eventStart } = event;
	const closedAt = Math.max(eventStart, ...answers.map(({ submittedAt }) => submittedAt));
	const campaignId = await ctx.db.insert("feedbackCampaigns", {
		eventId: event._id,
		status: "closed",
		opensAt: eventStart,
		closesAt: closedAt,
		closedAt,
		retentionAt: closedAt,
		retainedAt: closedAt,
		generation: 0,
		importKey: key,
	});
	const questions = createReportQuestions(defaultFeedbackFields);
	const responses = await Promise.all(
		answers.map(async (answer) => ({
			responseId: await ctx.db.insert("formResponses", { campaignId, ...answer }),
			texts: addResponseToReport(questions, answer.data).filter(({ fieldKey }) =>
				WRITTEN_KEYS.has(fieldKey),
			),
		})),
	);
	const company = await ctx.db.get(event.hostingCompany);
	const logo = company && (await ctx.db.get(company.logo));
	const reportId = await ctx.db.insert("feedbackReports", {
		campaignId,
		eventId: event._id,
		eventTitle: event.title,
		eventStart,
		companyName: company?.name ?? "",
		companyLogoId: logo?.image,
		recipientEmail: "",
		status: "approved",
		questions: questions.filter(({ answered }) => answered > 0),
		totalResponses: respondents,
		buildCursor: null,
		revision: 0,
		retentionAt: closedAt,
		approvedAt: closedAt,
		followupFinishedAt: closedAt,
	});
	await Promise.all(
		responses.flatMap(({ responseId, texts }) =>
			texts.map((text) =>
				ctx.db.insert("feedbackReportAnswers", { reportId, responseId, ...text, visible: true }),
			),
		),
	);
	return true;
}
