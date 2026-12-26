import { EVENT_CONTACT_EMAIL, INFO_EMAIL } from "@workspace/shared/constants/contact";
import { feedbackTokenSchema } from "@workspace/shared/feedback";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { isLocalDevelopment } from "../../auth/local";
import { sendEventEmail } from "../../events/planning/helpers";
import { hashLinkToken } from "../../lib/tokens";

export const FEEDBACK_REPLY_TO = EVENT_CONTACT_EMAIL;
export const feedbackSender = {
	from: `Navet <${INFO_EMAIL}>`,
	replyTo: [FEEDBACK_REPLY_TO],
};

export async function queueFeedbackEmail(
	ctx: MutationCtx,
	{
		campaign,
		inviteId,
		round,
		to,
		idempotencyKey,
		email,
	}: {
		campaign: Doc<"feedbackCampaigns">;
		inviteId: Id<"feedbackInvites">;
		round: number;
		to: string;
		idempotencyKey: string;
		email: { token: string; url: string; subject: string; html: string };
	},
) {
	const token = feedbackTokenSchema.parse(email.token);
	const { subject, html, url } = email;
	const emailId = isLocalDevelopment()
		? `local:${idempotencyKey}`
		: await sendEventEmail(ctx, campaign.eventId, {
				sendToOrganizers: false,
				...feedbackSender,
				to,
				subject,
				html,
				idempotencyKey,
			});
	const deliveryId = await ctx.db.insert("feedbackDeliveries", {
		campaignId: campaign._id,
		inviteId,
		round,
		emailId,
		queuedAt: Date.now(),
	});
	await ctx.db.insert("feedbackTokens", {
		inviteId,
		deliveryId,
		tokenHash: await hashLinkToken(token),
	});
	if (isLocalDevelopment())
		await ctx.db.insert("feedbackLocalEmails", { deliveryId, to, subject, html, url });
	return emailId;
}
