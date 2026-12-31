import { Resend, type SendEmailOptions } from "@convex-dev/resend";
import { components, internal } from "../_generated/api";
import { isLocalDevelopment } from "../auth/local";
import type { MutationCtx } from "../functions";

const LOCAL_ID_PREFIX = "local:";

// Keep the existing queue and webhook identity: reminders and feedback use this too.
export const trackedEmail: Resend = new Resend(components.feedbackResend, {
	testMode: false,
	onEmailEvent: internal.feedback.delivery.messages.onEmailEvent,
});

export const isLocalEmail = (emailId: string) => emailId.startsWith(LOCAL_ID_PREFIX);

export async function sendTrackedEmail(
	ctx: MutationCtx,
	email: SendEmailOptions & Readonly<{ idempotencyKey: string }>,
): Promise<string> {
	return isLocalDevelopment()
		? `${LOCAL_ID_PREFIX}${email.idempotencyKey}`
		: await trackedEmail.sendEmail(ctx, email);
}
