"use node";

import { render } from "@react-email/render";
import JobListingOrderAdminEmail from "@workspace/emails/job-listing-order-admin-email";
import JobListingOrderConfirmEmail from "@workspace/emails/job-listing-order-confirm-email";
import JobListingOrderPublishedEmail from "@workspace/emails/job-listing-order-published-email";
import JobListingOrderReceiptEmail from "@workspace/emails/job-listing-order-receipt-email";
import JobListingOrderRejectedEmail from "@workspace/emails/job-listing-order-rejected-email";
import { JOB_LISTING_ORDER_EMAIL } from "@workspace/shared/constants";
import {
	JOB_LISTING_ORDER_CONFIRM_PATH,
	JOB_LISTINGS_PATH,
} from "@workspace/shared/job-listing-orders";
import { formatNokFromOre } from "@workspace/shared/products";
import type { FunctionReturnType } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { isLocalDevelopment } from "../auth/local";
import { type ActionCtx, internalAction } from "../functions";
import { getBifrostOrigin, getHuginOrigin, getMidgardOrigin } from "../lib/origins";
import { transactionalEmail } from "../lib/transactionalEmail";
import { orderSender } from "./sender";

export function buildConfirmationUrl(token: string): string {
	const url = new URL(JOB_LISTING_ORDER_CONFIRM_PATH, getHuginOrigin());
	url.hash = new URLSearchParams({ token }).toString();
	return url.toString();
}

export async function sendConfirmationEmail(
	ctx: ActionCtx,
	{
		companyName,
		reference,
		token,
	}: Readonly<{ companyName: string; reference: string; token: string }>,
) {
	const url = buildConfirmationUrl(token);
	if (isLocalDevelopment()) console.log(`Bekreftelseslenke for ${reference}: ${url}`);
	const html = await render(JobListingOrderConfirmEmail({ companyName, reference, url }));
	await ctx.runMutation(internal.jobListingOrders.orders.sendConfirmation, {
		token,
		subject: `Bekreft bestillingen ${reference}`,
		html,
	});
}

const orderArgs = { orderId: v.id("jobListingOrders") };

type OrderContext = NonNullable<
	FunctionReturnType<typeof internal.jobListingOrders.orders.emailContext>
>;

const deliver = (
	ctx: ActionCtx,
	{ companyId, contact }: OrderContext,
	email: Readonly<{ subject: string; html: string; idempotencyKey: string }>,
) =>
	ctx.runMutation(internal.mail.company.send, {
		...orderSender,
		...email,
		companyId,
		to: contact.email,
	});

function createOrderEmail(send: (ctx: ActionCtx, order: OrderContext) => Promise<void>) {
	return internalAction({
		args: orderArgs,
		returns: v.null(),
		handler: async (ctx, { orderId }) => {
			const order = await ctx.runQuery(internal.jobListingOrders.orders.emailContext, { orderId });
			if (order) await send(ctx, order);
			return null;
		},
	});
}

export const sendReceipt = createOrderEmail(async (ctx, order) => {
	const html = await render(
		JobListingOrderReceiptEmail({
			companyName: order.companyName,
			reference: order.reference,
			productName: order.productName,
			quantity: order.quantity,
			price: formatNokFromOre(order.priceOre),
			titles: order.listings.map((listing) => listing.title),
			updateRequested: order.updateRequested,
		}),
	);
	await deliver(ctx, order, {
		subject: `Kvittering for bestilling ${order.reference}`,
		html,
		idempotencyKey: `order-receipt:${order.orderId}:${order.confirmedAt}`,
	});
});

export const sendAdminNotice = createOrderEmail(async (ctx, order) => {
	if (isLocalDevelopment()) return;
	const html = await render(
		JobListingOrderAdminEmail({
			companyName: order.companyName,
			reference: order.reference,
			quantity: order.quantity,
			price: formatNokFromOre(order.priceOre),
			updateRequested: order.updateRequested,
			reviewUrl: `${getBifrostOrigin()}${JOB_LISTINGS_PATH}`,
		}),
	);
	await transactionalEmail.sendEmail(ctx, {
		...orderSender,
		to: JOB_LISTING_ORDER_EMAIL,
		subject: `Ny bestilling ${order.reference}: ${order.companyName}`,
		html,
	});
});

export const sendPublicationNotice = createOrderEmail(async (ctx, order) => {
	const midgard = getMidgardOrigin();
	const html = await render(
		JobListingOrderPublishedEmail({
			companyName: order.companyName,
			reference: order.reference,
			listings: order.listings.map((listing) => ({
				title: listing.title,
				url: `${midgard}${JOB_LISTINGS_PATH}/${listing.jobListingId ?? ""}`,
			})),
		}),
	);
	await deliver(ctx, order, {
		subject: "Stillingsannonsene er publisert",
		html,
		idempotencyKey: `order-publication:${order.orderId}:${order.decidedAt}`,
	});
});

export const sendRejectionNotice = createOrderEmail(async (ctx, order) => {
	if (!order.rejectionReason) return;
	const html = await render(
		JobListingOrderRejectedEmail({
			companyName: order.companyName,
			reference: order.reference,
			reason: order.rejectionReason,
		}),
	);
	await deliver(ctx, order, {
		subject: `Bestilling ${order.reference} ble ikke publisert`,
		html,
		idempotencyKey: `order-rejection:${order.orderId}:${order.decidedAt}`,
	});
});

export { sendPublicationNotice as sendPublished, sendRejectionNotice as sendRejected };
