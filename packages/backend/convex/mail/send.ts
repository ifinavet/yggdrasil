import { pick } from "convex-helpers";
import type { Id } from "../_generated/dataModel";
import { isLocalDevelopment } from "../auth/local";
import type { MutationCtx } from "../functions";
import { trackedEmail } from "../lib/trackedEmail";
import { logEmail } from "./log";
import { findSenderId } from "./queries";
import type { Message } from "./recipients";

const MESSAGE_KEYS = ["from", "replyTo", "to", "cc", "bcc", "subject", "text"] as const;

export const pickMessage = (row: Message): Message => pick(row, [...MESSAGE_KEYS]);

export async function sendApprovedDraft(ctx: MutationCtx, draftId: Id<"emailDrafts">) {
	const draft = await ctx.db.get(draftId);
	if (!draft?.approval || draft.approval.version !== draft.version)
		throw new Error("Nobody has approved this version of the email");
	if (draft.sentEmailId) return;
	const message = pickMessage(draft);
	const isLocal = isLocalDevelopment();
	const providerId = isLocal
		? `local:${draftId}`
		: await trackedEmail.sendEmail(ctx, { ...message, idempotencyKey: `mail:${draftId}` });
	const sentEmailId = await logEmail(ctx, {
		...message,
		copyTo: draft.copyTo,
		providerId,
		status: isLocal ? "sent" : "queued",
		sentBy: await findSenderId(ctx, draft.approval.userId),
		approval: draft.approval,
	});
	await ctx.db.patch(draftId, { sentEmailId });
}
