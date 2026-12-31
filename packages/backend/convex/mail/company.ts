import type { SendEmailOptions } from "@convex-dev/resend";
import { toPlainText } from "@react-email/render";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../functions";
import { isLocalEmail, sendTrackedEmail } from "../lib/trackedEmail";
import { findEmail, logEmail } from "./log";

const PERSONAL_LINK = /\[?https?:\/\/[^\s\]]*[#?&]token=[^\s\]]*\]?/gi;

type CompanyEmail = SendEmailOptions &
	Readonly<{
		subject: string;
		html: string;
		idempotencyKey: string;
		companyId?: Id<"companies">;
	}>;

const toAddressList = (addresses: string | string[] = []) => [addresses].flat();

export async function sendCompanyEmail(ctx: MutationCtx, { companyId, ...email }: CompanyEmail) {
	const providerId = await sendTrackedEmail(ctx, email);
	const loggedEmail = await findEmail(ctx, providerId);
	if (loggedEmail) return { providerId, emailId: loggedEmail._id };
	const text = email.text ?? toPlainText(email.html);
	const emailId = await logEmail(ctx, {
		from: email.from,
		replyTo: toAddressList(email.replyTo),
		to: toAddressList(email.to),
		cc: toAddressList(email.cc),
		bcc: toAddressList(email.bcc),
		subject: email.subject,
		text: text.replaceAll(PERSONAL_LINK, "(personlig lenke)"),
		providerId,
		status: isLocalEmail(providerId) ? "sent" : "queued",
		companyId,
	});
	return { providerId, emailId };
}

export const send = internalMutation({
	args: {
		companyId: v.optional(v.id("companies")),
		from: v.string(),
		replyTo: v.array(v.string()),
		to: v.string(),
		subject: v.string(),
		html: v.string(),
		idempotencyKey: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, email) => {
		await sendCompanyEmail(ctx, email);
		return null;
	},
});
