import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";

export const REPORT_CLOSED = "Rapporten er anonymisert og kan ikke lenger endres eller deles.";

export async function findCampaignReport(ctx: QueryCtx, campaignId: Id<"feedbackCampaigns">) {
	return await ctx.db
		.query("feedbackReports")
		.withIndex("by_campaignId", (index) => index.eq("campaignId", campaignId))
		.unique();
}
