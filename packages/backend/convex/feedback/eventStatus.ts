import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import { findLatestCampaign } from "./delivery/campaigns";
import { findCampaignReport } from "./reports/helpers";

export type EventFeedbackStatus = "draft" | "delivered" | "open" | "scheduled" | "archived";

export async function loadEventFeedbackStatus(
	ctx: QueryCtx,
	eventId: Id<"events">,
): Promise<EventFeedbackStatus | null> {
	const campaign = await findLatestCampaign(ctx, eventId);
	if (!campaign) return null;
	if (campaign.importKey !== undefined) return "archived";
	const report = await findCampaignReport(ctx, campaign._id);
	if (report?.status === "draft") return "draft";
	if (report?.status === "approved" && report.deliveryStatus === "delivered") return "delivered";
	if (campaign.status === "open" || campaign.status === "scheduled") return campaign.status;
	return null;
}
