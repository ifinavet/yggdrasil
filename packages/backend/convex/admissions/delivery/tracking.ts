import type { EmailId, EmailStatus } from "@convex-dev/resend";
import { HOUR_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../functions";
import {
	canUpdateEmailDeliveryStatus,
	EMAIL_DELIVERY_ERRORS,
	EMAIL_DELIVERY_EVENT_STATUSES,
	type EmailDeliveryStatus,
} from "../../lib/emailDelivery";
import { isLocalEmail, trackedEmail } from "../../lib/trackedEmail";
import schema from "../../schema";
import { startDelivery } from "./workflow";

export const recordQueued = internalMutation({
	args: schema
		.doc("admissionDeliveries")
		.pick("periodId", "applicationId", "kind", "idempotencyKey", "emailId").fields,
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.idempotencyKey))
			.unique();
		if (existing?.emailId === args.emailId) return existing._id;
		if (existing) {
			await ctx.db.patch(existing._id, {
				emailId: args.emailId,
				status: "queued",
				error: undefined,
				nextCheckAt: undefined,
			});
			return existing._id;
		}
		return await ctx.db.insert("admissionDeliveries", {
			...args,
			status: "queued",
		});
	},
});

export const recordProviderEvent = internalMutation({
	args: { emailId: v.string(), type: v.string() },
	handler: async (ctx, { emailId, type }) => {
		const status = EMAIL_DELIVERY_EVENT_STATUSES[type];
		if (!status) return false;
		const delivery = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_emailId", (q) => q.eq("emailId", emailId))
			.unique();
		if (!delivery) return false;
		await updateStatus(ctx, delivery, status);
		return true;
	},
});
async function updateStatus(
	ctx: MutationCtx,
	delivery: Doc<"admissionDeliveries">,
	status: EmailDeliveryStatus,
) {
	if (delivery.status === status || !canUpdateEmailDeliveryStatus(delivery.status, status)) return;
	const error = EMAIL_DELIVERY_ERRORS[status];
	await ctx.db.patch(delivery._id, { status, error });
	if (error) {
		await startDelivery(ctx, {
			kind: "delivery_failure",
			periodId: delivery.periodId,
			applicationId: delivery.applicationId,
			deliveryId: delivery._id,
			revision: 1,
			idempotencyKey: `delivery-failure:${delivery._id}:${status}`,
			dueAt: Date.now(),
		});
	}
}

function getDeliveryStatus(
	provider: EmailStatus | null,
	overdue: boolean,
): EmailDeliveryStatus | undefined {
	if (provider?.complained) return "complained";
	if (provider?.bounced || provider?.status === "bounced") return "bounced";
	if (provider?.failed || provider?.status === "failed" || provider?.status === "cancelled")
		return "failed";
	if (provider?.status === "delivered") return "delivered";
	if (provider?.status === "delivery_delayed" || provider?.deliveryDelayed || overdue)
		return "delayed";
	if (provider?.status === "sent") return "sent";
}

export const recover = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		for (const status of ["queued", "sent", "delayed"] as const) {
			const deliveries = await ctx.db
				.query("admissionDeliveries")
				.withIndex("by_status_and_nextCheckAt", (q) =>
					q.eq("status", status).lte("nextCheckAt", now),
				)
				.take(30);
			await Promise.all(
				deliveries.map(async (delivery) => {
					await ctx.db.patch(delivery._id, { nextCheckAt: now + HOUR_MS });
					if (isLocalEmail(delivery.emailId)) return;
					const provider = await trackedEmail.status(ctx, delivery.emailId as EmailId);
					const next = getDeliveryStatus(provider, now - delivery._creationTime >= HOUR_MS);
					if (next) await updateStatus(ctx, delivery, next);
				}),
			);
		}
	},
});
