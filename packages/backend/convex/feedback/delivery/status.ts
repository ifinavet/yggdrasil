import { getFeedbackRoundTime, REMINDER_DAYS } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { type QueryCtx, query } from "../../functions";
import { findLatestCampaign, isAttendedRegistration } from "./campaigns";

const MAX_INVITES = 2000;
const deliveryRounds = [0, ...REMINDER_DAYS] as const;

function countBy<T>(items: readonly T[], predicate: (item: T) => boolean) {
	return items.filter(predicate).length;
}

function summarizeRound(
	campaign: Doc<"feedbackCampaigns">,
	deliveries: readonly Doc<"feedbackDeliveries">[],
	round: (typeof deliveryRounds)[number],
) {
	const sent = deliveries.filter((delivery) => delivery.round === round);
	return {
		round,
		at: getFeedbackRoundTime(campaign.opensAt, round),
		sent: sent.length,
		delivered: countBy(sent, ({ outcome }) => outcome === "delivered"),
		failed: countBy(sent, ({ outcome }) => outcome === "failed"),
	};
}

async function countAttendingOrganizers(ctx: QueryCtx, eventId: Id<"events">) {
	const organizers = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (index) => index.eq("eventId", eventId))
		.collect();
	const registrations = await Promise.all(
		organizers.map(({ userId }) =>
			ctx.db
				.query("registrations")
				.withIndex("by_eventId_and_userId", (index) =>
					index.eq("eventId", eventId).eq("userId", userId),
				)
				.first(),
		),
	);
	return countBy(registrations, (registration) =>
		registration ? isAttendedRegistration(registration) : false,
	);
}

export const getEventFeedbackDelivery = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const campaign = await findLatestCampaign(ctx, eventId);
		if (!campaign || campaign.importKey !== undefined) return null;
		if (campaign.status === "cancelled" && !campaign.failure) return null;
		const [invites, deliveries, skippedOrganizers] = await Promise.all([
			ctx.db
				.query("feedbackInvites")
				.withIndex("by_campaignId", (index) => index.eq("campaignId", campaign._id))
				.take(MAX_INVITES),
			ctx.db
				.query("feedbackDeliveries")
				.withIndex("by_campaignId", (index) => index.eq("campaignId", campaign._id))
				.take(MAX_INVITES * deliveryRounds.length),
			countAttendingOrganizers(ctx, eventId),
		]);
		const rounds = deliveryRounds.map((round) => summarizeRound(campaign, deliveries, round));
		return {
			status: campaign.status,
			opensAt: campaign.opensAt,
			closesAt: campaign.closedAt ?? campaign.closesAt,
			failure: campaign.failure,
			rounds,
			invited: invites.length,
			skippedOrganizers,
			responded: countBy(invites, ({ responded }) => responded),
			failed:
				rounds.reduce((total, { failed }) => total + failed, 0) +
				countBy(invites, ({ failure }) => failure !== undefined),
		};
	},
});
