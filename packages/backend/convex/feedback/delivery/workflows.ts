import { getFeedbackRoundTime, REMINDER_DAYS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { workflow } from "../../lib/workflow";
import { campaignArgs } from "./campaigns";

const deliveryRetry = { maxAttempts: 5, initialBackoffMs: 1000, base: 2 };

// Keep these definitions stable while campaigns are sleeping; changed sequences need a new version.
export const campaignV1 = workflow
	.define({ args: { ...campaignArgs, opensAt: v.number(), closesAt: v.number() } })
	.handler(async (step, { opensAt, closesAt, ...campaign }): Promise<void> => {
		const opened = await step.runMutation(
			internal.feedback.delivery.campaigns.openCampaign,
			campaign,
			{ runAt: opensAt },
		);
		if (opened)
			await step.runMutation(internal.feedback.delivery.campaigns.closeCampaign, campaign, {
				runAt: closesAt,
			});
	});

export const participantsV1 = workflow
	.define({ args: campaignArgs })
	.handler(async (step, campaign): Promise<void> => {
		let cursor: string | null = null;
		do {
			cursor = await step.runMutation(internal.feedback.delivery.campaigns.inviteParticipants, {
				...campaign,
				cursor,
			});
		} while (cursor !== null);
	});

export const invitationV1 = workflow
	.define({
		args: { inviteId: v.id("feedbackInvites"), generation: v.number(), opensAt: v.number() },
	})
	.handler(async (step, { opensAt, ...invitation }): Promise<void> => {
		for (const round of [0, ...REMINDER_DAYS] as const) {
			await step.runAction(
				internal.feedback.delivery.mail.sendFeedbackEmail,
				{ ...invitation, round },
				{
					runAt: getFeedbackRoundTime(opensAt, round),
					retry: deliveryRetry,
				},
			);
		}
	});

export const lateInvitationV1 = workflow
	.define({
		args: {
			inviteId: v.id("feedbackInvites"),
			generation: v.number(),
			opensAt: v.number(),
			reminderDays: v.array(v.union(v.literal(3), v.literal(7), v.literal(11))),
		},
	})
	.handler(async (step, { opensAt, reminderDays, ...invitation }): Promise<void> => {
		await step.runAction(
			internal.feedback.delivery.mail.sendFeedbackEmail,
			{ ...invitation, round: 0 },
			{ retry: deliveryRetry },
		);
		for (const round of reminderDays) {
			await step.runAction(
				internal.feedback.delivery.mail.sendFeedbackEmail,
				{ ...invitation, round },
				{ runAt: getFeedbackRoundTime(opensAt, round), retry: deliveryRetry },
			);
		}
	});
