import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { hashSha256 } from "../../lib/tokens";
import { findLatestCampaign } from "../delivery/campaigns";

export const REPORT_CLOSED = "Rapporten er anonymisert og kan ikke lenger endres eller deles.";

export async function findCampaignReport(ctx: QueryCtx, campaignId: Id<"feedbackCampaigns">) {
	return await ctx.db
		.query("feedbackReports")
		.withIndex("by_campaignId", (index) => index.eq("campaignId", campaignId))
		.unique();
}

export async function findEventReport(ctx: QueryCtx, eventId: Id<"events">) {
	const campaign = await findLatestCampaign(ctx, eventId);
	return campaign && (await findCampaignReport(ctx, campaign._id));
}

export async function shuffleAnswers<Answer extends Readonly<{ _id: Id<"feedbackReportAnswers"> }>>(
	answers: readonly Answer[],
) {
	const hashed = await Promise.all(
		answers.map(async (answer) => ({ answer, hash: await hashSha256(answer._id) })),
	);
	hashed.sort((a, b) => a.hash.localeCompare(b.hash));
	return hashed.map(({ answer }) => answer);
}
