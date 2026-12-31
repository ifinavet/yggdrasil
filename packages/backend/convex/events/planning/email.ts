import type { SendEmailOptions } from "@convex-dev/resend";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../functions";
import { trackedEmail } from "../../lib/trackedEmail";
import { getOrganizerEmails } from "../queries";

export async function sendEventEmail(
	ctx: MutationCtx,
	eventId: Id<"events">,
	{ sendToOrganizers, to, cc, ...email }: SendEmailOptions & { sendToOrganizers: boolean },
) {
	const bcc = sendToOrganizers ? await getOrganizerEmails(ctx, eventId, to) : undefined;
	return trackedEmail.sendEmail(ctx, { ...email, to, cc, bcc });
}
