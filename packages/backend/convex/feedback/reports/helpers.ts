import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";

export async function reportForCampaign(ctx: QueryCtx, campaignId: Id<"feedbackCampaigns">) {
	return await ctx.db
		.query("feedbackReports")
		.withIndex("by_campaignId", (index) => index.eq("campaignId", campaignId))
		.unique();
}
