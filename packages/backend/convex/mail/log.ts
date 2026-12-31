import type { EmailId } from "@convex-dev/resend";
import { MINUTE_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../functions";
import {
	canUpdateEmailDeliveryStatus,
	EMAIL_DELIVERY_EVENT_STATUSES,
	type EmailDeliveryStatus,
} from "../lib/emailDelivery";
import { trackedEmail } from "../lib/trackedEmail";
import { classifyRecipients, type Message } from "./recipients";

const RECOVERY_AGE_MS = 10 * MINUTE_MS;
const MAX_RECOVERED = 50;

const PROVIDER_STATUSES: Readonly<Record<string, EmailDeliveryStatus | undefined>> = {
	sent: "sent",
	delivered: "delivered",
	delivery_delayed: "delayed",
	bounced: "bounced",
	failed: "failed",
	cancelled: "failed",
};

export async function logEmail(
	ctx: MutationCtx,
	{
		companyId,
		copyTo,
		...email
	}: Message &
		Pick<Doc<"emails">, "providerId" | "status" | "sentBy" | "approval"> & {
			companyId?: Id<"companies">;
			copyTo?: string;
		},
) {
	const { recipients, audience } = await classifyRecipients(ctx, { ...email, copyTo }, companyId);
	const emailId = await ctx.db.insert("emails", { ...email, audience });
	for (const recipient of recipients)
		await ctx.db.insert("emailRecipients", { emailId, ...recipient });
	return emailId;
}

async function updateStatus(
	ctx: MutationCtx,
	{ _id, status }: Doc<"emails">,
	next: EmailDeliveryStatus | undefined,
) {
	if (next && next !== status && canUpdateEmailDeliveryStatus(status, next))
		await ctx.db.patch(_id, { status: next });
}

export const findEmail = (ctx: MutationCtx, providerId: string) =>
	ctx.db
		.query("emails")
		.withIndex("by_providerId", (q) => q.eq("providerId", providerId))
		.unique();

export async function recordEmailEvent(ctx: MutationCtx, providerId: string, type: string) {
	const email = await findEmail(ctx, providerId);
	if (email) await updateStatus(ctx, email, EMAIL_DELIVERY_EVENT_STATUSES[type]);
}

export const recover = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const queued = await ctx.db
			.query("emails")
			.withIndex("by_status", (q) =>
				q.eq("status", "queued").lt("_creationTime", Date.now() - RECOVERY_AGE_MS),
			)
			.take(MAX_RECOVERED);
		for (const email of queued) {
			const providerStatus = await trackedEmail.status(ctx, email.providerId as EmailId);
			await updateStatus(
				ctx,
				email,
				providerStatus ? PROVIDER_STATUSES[providerStatus.status] : "failed",
			);
		}
		return null;
	},
});
