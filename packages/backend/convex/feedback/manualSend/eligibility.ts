import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { findRecipientEmail } from "../../events/helper";
import { internalMutation, internalQuery, type QueryCtx, query } from "../../functions";
import { formatFullName } from "../../users/names";
import {
	FRESH_INVITE_FLAGS,
	findFeedbackFormVersion,
	findLatestCampaign,
} from "../delivery/campaigns";
import { loadFeedbackEmailContext } from "../delivery/emailContext";
import { queueFeedbackEmail } from "../delivery/queue";

const MAX_REGISTRANTS = 500;
const invitationRound = 0;
const recipientArgs = { eventId: v.id("events"), userId: v.id("users") };

function isCollectingFeedback(event: Doc<"events">, campaign: Doc<"feedbackCampaigns">) {
	return (
		event.feedbackEnabled === true &&
		event.published &&
		!event.externalEvent &&
		(campaign.status === "scheduled" || campaign.status === "open") &&
		Date.now() < campaign.closesAt
	);
}

async function loadManualSendContext(
	ctx: QueryCtx,
	{ eventId, userId }: { eventId: Id<"events">; userId: Id<"users"> },
) {
	const sender = await requireRole(ctx, internalRoles);
	const event = await ctx.db.get(eventId);
	if (!event) throw new ConvexError("Fant ikke arrangementet.");
	const campaign = await findLatestCampaign(ctx, eventId);
	if (!campaign || !isCollectingFeedback(event, campaign))
		throw new ConvexError("Arrangementet har ingen aktiv innsamling av tilbakemeldinger.");
	const [registration, recipient, existingInvite] = await Promise.all([
		ctx.db
			.query("registrations")
			.withIndex("by_eventId_and_userId", (index) =>
				index.eq("eventId", eventId).eq("userId", userId),
			)
			.first(),
		ctx.db.get(userId),
		ctx.db
			.query("feedbackInvites")
			.withIndex("by_campaignId_and_userId", (index) =>
				index.eq("campaignId", campaign._id).eq("userId", userId),
			)
			.unique(),
	]);
	if (registration?.status !== "registered" || !recipient || recipient.deleted)
		throw new ConvexError("Deltakeren er ikke påmeldt arrangementet.");
	if (existingInvite) throw new ConvexError("Deltakeren har allerede fått skjemaet.");
	const formVersionId = campaign.formVersionId ?? (await findFeedbackFormVersion(ctx, event))?._id;
	if (!formVersionId) throw new ConvexError("Velg et publisert skjema.");
	const email = await loadFeedbackEmailContext(ctx, event, recipient);
	if (!email) throw new ConvexError("Fant ikke bedriften.");
	return { sender, campaign, registration, recipient, formVersionId, email };
}

export const listRegistrants = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const registrations = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdStatusAndRegistrationTime", (index) =>
				index.eq("eventId", eventId).eq("status", "registered"),
			)
			.take(MAX_REGISTRANTS);
		const users = await Promise.all(registrations.map(({ userId }) => ctx.db.get(userId)));
		return users
			.filter((user): user is Doc<"users"> => user !== null && !user.deleted)
			.map((user) => ({ userId: user._id, name: formatFullName(user), email: user.email }));
	},
});

export const prepare = internalQuery({
	args: recipientArgs,
	handler: async (ctx, args) => (await loadManualSendContext(ctx, args)).email,
});

export const enqueue = internalMutation({
	args: {
		...recipientArgs,
		token: v.string(),
		url: v.string(),
		subject: v.string(),
		html: v.string(),
	},
	handler: async (ctx, args): Promise<string> => {
		const context = await loadManualSendContext(ctx, args);
		if (!context.campaign.formVersionId)
			await ctx.db.patch(context.campaign._id, { formVersionId: context.formVersionId });
		const inviteId = await ctx.db.insert("feedbackInvites", {
			campaignId: context.campaign._id,
			userId: context.recipient._id,
			registrationId: context.registration._id,
			...FRESH_INVITE_FLAGS,
			sentBy: context.sender._id,
			formVersionId: context.formVersionId,
		});
		await queueFeedbackEmail(ctx, {
			campaign: context.campaign,
			inviteId,
			round: invitationRound,
			to: await findRecipientEmail(ctx, args.eventId, context.recipient),
			idempotencyKey: `feedback-manual:${inviteId}`,
			email: args,
		});
		return formatFullName(context.recipient);
	},
});
