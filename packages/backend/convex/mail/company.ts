import type { SendEmailOptions } from "@convex-dev/resend";
import { toPlainText } from "@react-email/render";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { isLocalDevelopment } from "../auth/local";
import { internalMutation, type MutationCtx } from "../functions";
import { trackedEmail } from "../lib/trackedEmail";
import { logEmail } from "./log";

const PERSONAL_LINK = /\[?https?:\/\/[^\s\]]*[#?&]token=[^\s\]]*\]?/gi;

type CompanyEmail = SendEmailOptions &
	Readonly<{ subject: string; html: string; companyId?: Id<"companies"> }>;

const listAddresses = (addresses: string | string[] = []) => [addresses].flat();

export async function sendCompanyEmail(ctx: MutationCtx, { companyId, ...email }: CompanyEmail) {
	const isLocal = isLocalDevelopment();
	const providerId = isLocal
		? `local:${email.idempotencyKey ?? crypto.randomUUID()}`
		: await trackedEmail.sendEmail(ctx, email);
	const text = email.text ?? toPlainText(email.html);
	const emailId = await logEmail(ctx, {
		from: email.from,
		replyTo: listAddresses(email.replyTo),
		to: listAddresses(email.to),
		cc: listAddresses(email.cc),
		bcc: listAddresses(email.bcc),
		subject: email.subject,
		text: text.replaceAll(PERSONAL_LINK, "(personlig lenke)"),
		providerId,
		status: isLocal ? "sent" : "queued",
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
	},
	returns: v.null(),
	handler: async (ctx, email) => {
		await sendCompanyEmail(ctx, email);
		return null;
	},
});
