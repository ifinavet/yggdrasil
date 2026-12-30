import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../functions";
import { findLatestCampaign } from "../delivery/campaigns";
import { findCampaignReport } from "./helpers";

export async function findFollowupEnd(
	ctx: MutationCtx,
	event: Doc<"events">,
): Promise<number | null> {
	const campaign = await findLatestCampaign(ctx, event._id);
	if (!campaign) return event.feedbackEnabled ? null : event.eventStart;
	if (campaign.status === "cancelled") return campaign.closedAt ?? event.eventStart;
	if (campaign.status !== "closed") return null;
	const report = await findCampaignReport(ctx, campaign._id);
	if (!report && !campaign.formVersionId) return campaign.closedAt ?? campaign.closesAt;
	if (!report || report.status === "building") return null;
	if (report.status !== "revoked" && report.deliveryStatus === "failed") return null;
	if (report.followupFinishedAt !== undefined) return report.followupFinishedAt;
	if (
		report.deliveryStatus === "delivered" ||
		report.totalResponses === 0 ||
		report.status === "revoked"
	) {
		const now = Date.now();
		await ctx.db.patch(report._id, { followupFinishedAt: now });
		return now;
	}
	return null;
}
