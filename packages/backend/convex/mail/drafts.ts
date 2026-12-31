import { formatEmailFields } from "@workspace/shared/email";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { type MutationCtx, mutation, type QueryCtx } from "../functions";
import { EMAIL_DELIVERY_LABELS, isEmailDeliveryFailure } from "../lib/emailDelivery";
import { parseOrThrow } from "../lib/validators";
import { type MessageInput, messageSchema } from "./message";
import { mailRateLimiter } from "./rateLimits";
import { classifyRecipients, type Message } from "./recipients";
import { messageFields } from "./schema";
import { pickMessage, sendApprovedDraft } from "./send";
import { listSenders, requireSender } from "./senders";

export type DraftInput = MessageInput & { sender?: string };

export const draftView = v.object({
	draftId: v.id("emailDrafts"),
	version: v.number(),
	...messageFields,
	senders: v.array(v.object({ from: v.string(), address: v.string() })),
	delivery: v.optional(v.object({ label: v.string(), hasFailed: v.boolean() })),
});

async function requireOwnDraft(ctx: QueryCtx, draftId: Id<"emailDrafts">) {
	const user = await requireRole(ctx, internalRoles);
	const draft = await ctx.db.get(draftId);
	if (draft?.userId !== user._id) throw new ConvexError("Fant ikke e-posten.");
	return { user, draft };
}

export async function createDraft(ctx: MutationCtx, { sender, ...input }: DraftInput) {
	const user = await requireRole(ctx, internalRoles);
	const [{ from, address }, { address: copyAddress }] = await Promise.all([
		requireSender(ctx, user, sender),
		requireSender(ctx, user),
	]);
	const message = parseOrThrow(
		messageSchema,
		{ ...input, bcc: [...input.bcc, copyAddress] },
		"E-posten er ugyldig.",
	);
	return await ctx.db.insert("emailDrafts", {
		...message,
		from,
		replyTo: [address],
		userId: user._id,
		version: 1,
	});
}

export async function loadDraft(ctx: QueryCtx, draftId: Id<"emailDrafts">) {
	const { user, draft } = await requireOwnDraft(ctx, draftId);
	const sentEmail = draft.sentEmailId && (await ctx.db.get(draft.sentEmailId));
	return {
		draftId,
		version: draft.version,
		...pickMessage(draft),
		senders: draft.approval ? [] : await listSenders(ctx, user),
		delivery: sentEmail
			? {
					label: EMAIL_DELIVERY_LABELS[sentEmail.status],
					hasFailed: isEmailDeliveryFailure(sentEmail.status),
				}
			: undefined,
	};
}

export const formatDraft = (draft: Message) => `${formatEmailFields(draft)}\n${draft.text}`;

export async function isOpenDraft(ctx: QueryCtx, draftId: Id<"emailDrafts">) {
	const { draft } = await requireOwnDraft(ctx, draftId);
	return (await classifyRecipients(ctx, draft)).audience === "internals";
}

export const chooseSender = mutation({
	args: { draftId: v.id("emailDrafts"), address: v.string() },
	returns: v.null(),
	handler: async (ctx, { draftId, address }) => {
		const { user, draft } = await requireOwnDraft(ctx, draftId);
		if (draft.approval) throw new ConvexError("E-posten er allerede sendt.");
		const sender = await requireSender(ctx, user, address);
		if (sender.from !== draft.from)
			await ctx.db.patch(draftId, {
				from: sender.from,
				replyTo: [sender.address],
				version: draft.version + 1,
			});
		return null;
	},
});

export async function approveDraft(
	ctx: MutationCtx,
	{ draftId, version }: { draftId: Id<"emailDrafts">; version?: number },
) {
	const { user, draft } = await requireOwnDraft(ctx, draftId);
	if (draft.approval) return;
	if (version !== draft.version)
		throw new ConvexError("E-posten er endret siden du så den. Les den på nytt før du sender.");
	const senders = await listSenders(ctx, user);
	if (!senders.some(({ from }) => from === draft.from))
		throw new ConvexError(`Du kan ikke lenger sende fra ${draft.from}. Velg en annen avsender.`);
	const receivers = [...draft.to, ...draft.cc, ...draft.bcc].filter(
		(address) => address !== senders[0]?.address,
	);
	const { ok } = await mailRateLimiter.limit(ctx, "mailRecipient", {
		key: user._id,
		count: Math.max(1, receivers.length),
	});
	if (!ok) throw new ConvexError("Du har sendt mye e-post på kort tid. Prøv igjen om en time.");
	await ctx.db.patch(draftId, {
		approval: { userId: user._id, approvedAt: Date.now(), version },
	});
	await sendApprovedDraft(ctx, draftId);
}

export async function removeDraft(ctx: MutationCtx, draftId: Id<"emailDrafts">) {
	if (await ctx.db.get(draftId)) await ctx.db.delete(draftId);
}
