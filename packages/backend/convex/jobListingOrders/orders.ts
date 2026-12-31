import {
	buildJobListingOrderSchema,
	calculateOrderPriceOre,
	JOB_LISTINGS_PATH,
	type JobListingOrderForm,
} from "@workspace/shared/job-listing-orders";
import { formatOrderAlert } from "@workspace/shared/slack/alerts";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { getOsloDay } from "@workspace/shared/time";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { dropUnclaimedAddress, linkBilling } from "../companies/billingAddresses";
import { findCompanyByOrgNumber } from "../companies/helper";
import { deleteUnreferencedLogo } from "../companies/logos";
import { requireCompanyProfile } from "../companies/newCompany";
import { billingFields } from "../companies/schema";
import { openUpdateRequest, sanitizeCompanyChanges } from "../companies/updateRequests";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../functions";
import {
	buildClosedLinkStates,
	buildConfirmationFields,
	getConfirmationState,
} from "../lib/emailConfirmation";
import { getBifrostOrigin } from "../lib/origins";
import { hashLinkToken } from "../lib/tokens";
import { parseOrThrow } from "../lib/validators";
import { sendCompanyEmail } from "../mail/company";
import { removeEmail } from "../mail/erasure";
import { orderRateLimiter } from "./rateLimits";
import { sanitizeRichText } from "./sanitize";
import { orderContact, orderItemFields } from "./schema";
import { orderSender } from "./sender";
import { loadOrderSettings } from "./settings";

export const FEEDBACK_MAX_LENGTH = 1000;

export const orderFormArgs = v.object({
	company: v.union(
		v.object({ kind: v.literal("existing"), companyId: v.string() }),
		v.object({
			kind: v.literal("new"),
			orgNumber: v.string(),
			displayName: v.string(),
			description: v.string(),
			logo: v.string(),
		}),
	),
	companyChanges: v.optional(
		v.object({
			displayName: v.optional(v.string()),
			description: v.optional(v.string()),
			logo: v.optional(v.string()),
		}),
	),
	productId: v.string(),
	startup: v.boolean(),
	listings: v.array(v.object(orderItemFields)),
	contact: orderContact,
	billing: billingFields,
	ehfInvoice: v.optional(v.boolean()),
	note: v.optional(v.string()),
	confirmAmount: v.boolean(),
});

export type OrderFormArgs = Infer<typeof orderFormArgs>;

export function parseOrderForm(
	form: unknown,
	settings: Parameters<typeof buildJobListingOrderSchema>[0],
	now: number,
): JobListingOrderForm {
	return parseOrThrow(
		buildJobListingOrderSchema(settings, getOsloDay(now)),
		form,
		"Bestillingen er ugyldig.",
	);
}

async function generateOrderReference(ctx: MutationCtx, now: number): Promise<string> {
	const year = Number(getOsloDay(now).slice(0, 4));
	const orderCounter = await ctx.db
		.query("jobListingOrderCounters")
		.withIndex("by_year", (q) => q.eq("year", year))
		.unique();
	const sequenceNumber = (orderCounter?.last ?? 0) + 1;
	if (orderCounter) await ctx.db.patch(orderCounter._id, { last: sequenceNumber });
	else await ctx.db.insert("jobListingOrderCounters", { year, last: sequenceNumber });
	return `JL-${year}-${String(sequenceNumber).padStart(4, "0")}`;
}

async function addConfirmation(ctx: MutationCtx, orderId: Id<"jobListingOrders">, token: string) {
	const fields = await buildConfirmationFields(token, Date.now());
	const { expiresAt } = fields;
	await ctx.db.insert("jobListingOrderConfirmations", {
		orderId,
		...fields,
	});
	await ctx.scheduler.runAt(expiresAt, internal.jobListingOrders.orders.purgeUnconfirmed, {
		orderId,
	});
}

type OrderCompany = {
	companyId?: Id<"companies">;
	newCompany?: NonNullable<Doc<"jobListingOrders">["newCompany"]>;
	companyChanges?: NonNullable<Doc<"jobListingOrders">["companyChanges"]>;
	companyName: string;
};

async function resolveOrderCompany(
	ctx: MutationCtx,
	orderForm: JobListingOrderForm,
	registryName: string | undefined,
): Promise<OrderCompany> {
	if (orderForm.company.kind === "existing") {
		const companyId = ctx.db.normalizeId("companies", orderForm.company.companyId);
		const company = companyId ? await ctx.db.get(companyId) : null;
		if (!company) throw new ConvexError("Fant ikke bedriften. Last inn siden på nytt.");
		return {
			companyId: company._id,
			companyChanges: await sanitizeCompanyChanges(ctx, orderForm.companyChanges),
			companyName: company.name,
		};
	}

	if (!registryName) throw new ConvexError("Fant ikke bedriften i Enhetsregisteret.");
	if (await findCompanyByOrgNumber(ctx, Number(orderForm.company.orgNumber))) {
		throw new ConvexError("Bedriften er allerede registrert. Velg den fra listen.");
	}
	return {
		newCompany: {
			orgNumber: orderForm.company.orgNumber,
			registryName,
			...(await requireCompanyProfile(ctx, orderForm.company)),
		},
		companyName: orderForm.company.displayName,
	};
}

const insertedOrder = v.object({
	orderId: v.id("jobListingOrders"),
	reference: v.string(),
	email: v.string(),
	companyName: v.string(),
	send: v.boolean(),
});

export const insertOrder = internalMutation({
	args: {
		form: orderFormArgs,
		submissionId: v.string(),
		token: v.string(),
		registryName: v.optional(v.string()),
	},
	returns: insertedOrder,
	handler: async (ctx, { form, submissionId, token, registryName }) => {
		const existing = await ctx.db
			.query("jobListingOrders")
			.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
			.unique();
		if (existing) {
			const send = existing.status === "awaiting_email";
			if (send) await addConfirmation(ctx, existing._id, token);
			return {
				orderId: existing._id,
				reference: existing.reference,
				email: existing.contact.email,
				companyName: await findOrderCompanyName(ctx, existing),
				send,
			};
		}

		const now = Date.now();
		const settings = await loadOrderSettings(ctx);
		if (!settings.open) throw new ConvexError("Bestillingsskjemaet er stengt.");
		const orderForm = parseOrderForm(form, settings, now);

		const productId = ctx.db.normalizeId("products", orderForm.productId);
		const product = productId ? await ctx.db.get(productId) : null;
		if (!product?.active || product.category !== "job_listing" || !product.volumeTiers?.length) {
			throw new ConvexError("Pakken finnes ikke lenger. Last inn siden på nytt.");
		}

		const { companyId, newCompany, companyChanges, companyName } = await resolveOrderCompany(
			ctx,
			orderForm,
			registryName,
		);
		const reference = await generateOrderReference(ctx, now);
		const orderId = await ctx.db.insert("jobListingOrders", {
			reference,
			submissionId,
			status: "awaiting_email",
			companyId,
			newCompany,
			companyChanges,
			productId: product._id,
			productName: product.name,
			startup: orderForm.startup,
			quantity: orderForm.listings.length,
			priceOre: calculateOrderPriceOre(product, orderForm.listings.length, orderForm.startup),
			vatRate: product.vatRate,
			contact: orderForm.contact,
			billing: await linkBilling(ctx, companyId, orderForm.billing),
			ehfInvoice: orderForm.ehfInvoice,
			note: orderForm.note || undefined,
		});
		for (const [position, listing] of orderForm.listings.entries()) {
			await ctx.db.insert("jobListingOrderItems", {
				orderId,
				position,
				...listing,
				description: sanitizeRichText(listing.description),
			});
		}
		await addConfirmation(ctx, orderId, token);

		return {
			orderId,
			reference,
			email: orderForm.contact.email,
			companyName,
			send: true,
		};
	},
});

export const addConfirmationToken = internalMutation({
	args: { submissionId: v.string(), token: v.string() },
	returns: v.union(v.null(), insertedOrder),
	handler: async (ctx, { submissionId, token }) => {
		const order = await ctx.db
			.query("jobListingOrders")
			.withIndex("by_submissionId", (q) => q.eq("submissionId", submissionId))
			.unique();
		if (order?.status !== "awaiting_email") return null;
		await addConfirmation(ctx, order._id, token);
		return {
			orderId: order._id,
			reference: order.reference,
			email: order.contact.email,
			companyName: await findOrderCompanyName(ctx, order),
			send: true,
		};
	},
});

export async function findOrderCompanyName(
	ctx: QueryCtx,
	order: Doc<"jobListingOrders">,
): Promise<string> {
	if (order.newCompany) return order.newCompany.displayName;
	const company = order.companyId ? await ctx.db.get(order.companyId) : null;
	return company?.name ?? "";
}

export async function listOrderItems(ctx: QueryCtx, orderId: Id<"jobListingOrders">) {
	return await ctx.db
		.query("jobListingOrderItems")
		.withIndex("by_orderId_and_position", (q) => q.eq("orderId", orderId))
		.take(50);
}

const receipt = v.object({
	reference: v.string(),
	companyName: v.string(),
	productName: v.string(),
	quantity: v.number(),
	priceOre: v.number(),
	contactEmail: v.string(),
	titles: v.array(v.string()),
	updateRequested: v.boolean(),
	feedbackGiven: v.boolean(),
});

async function buildReceipt(ctx: QueryCtx, order: Doc<"jobListingOrders">) {
	const items = await listOrderItems(ctx, order._id);
	return {
		reference: order.reference,
		companyName: await findOrderCompanyName(ctx, order),
		productName: order.productName,
		quantity: order.quantity,
		priceOre: order.priceOre,
		contactEmail: order.contact.email,
		titles: items.map((item) => item.title),
		updateRequested: order.companyChanges !== undefined,
		feedbackGiven: order.feedback !== undefined,
	};
}

async function findConfirmation(ctx: QueryCtx, token: string) {
	const tokenHash = await hashLinkToken(token);
	return await ctx.db
		.query("jobListingOrderConfirmations")
		.withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
		.unique();
}

async function openLink(ctx: QueryCtx, token: string, now: number) {
	const confirmation = await findConfirmation(ctx, token);
	const order = confirmation ? await ctx.db.get(confirmation.orderId) : null;
	if (!confirmation || !order) return { state: "invalid" as const };
	if (getConfirmationState(confirmation, now) === "expired") return { state: "expired" as const };
	if (confirmation.usedAt) return { state: "confirmed" as const, confirmation, order };
	if (order.status !== "awaiting_email") return { state: "invalid" as const };
	return { state: "pending" as const, confirmation, order };
}

const closedStates = buildClosedLinkStates(receipt);

export const link = query({
	args: { token: v.string() },
	returns: v.union(v.object({ state: v.literal("pending") }), ...closedStates),
	handler: async (ctx, { token }) => {
		const linkState = await openLink(ctx, token, Date.now());
		if (linkState.state === "confirmed") {
			return { state: linkState.state, receipt: await buildReceipt(ctx, linkState.order) };
		}
		return { state: linkState.state };
	},
});

export const confirm = mutation({
	args: { token: v.string() },
	returns: v.union(...closedStates),
	handler: async (ctx, { token }) => {
		const now = Date.now();
		const linkState = await openLink(ctx, token, now);
		if (linkState.state === "expired" || linkState.state === "invalid")
			return { state: linkState.state };
		const { confirmation, order } = linkState;

		if (linkState.state === "pending") {
			await ctx.db.patch(confirmation._id, { usedAt: now });
			await ctx.db.patch(order._id, { status: "confirmed", confirmedAt: now });
			if (order.companyId && order.companyChanges) {
				await openUpdateRequest(ctx, { orderId: order._id }, order.companyId, order.companyChanges);
			}
			await ctx.scheduler.runAfter(0, internal.jobListingOrders.emails.sendReceipt, {
				orderId: order._id,
			});
			await ctx.scheduler.runAfter(0, internal.jobListingOrders.emails.sendAdminNotice, {
				orderId: order._id,
			});
			await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, {
				channel: SYSTEM_ALERTS_CHANNEL,
				clientMsgId: `job-listing-order-${order._id}`,
				text: formatOrderAlert({
					company: await findOrderCompanyName(ctx, order),
					type: order.productName,
					title: (await listOrderItems(ctx, order._id)).map((item) => item.title),
					additionalNotes: order.note,
					estimatedRevenueOre: order.priceOre,
					url: `${getBifrostOrigin()}${JOB_LISTINGS_PATH}`,
				}),
			});
		}

		return { state: "confirmed" as const, receipt: await buildReceipt(ctx, order) };
	},
});

export const saveFeedback = mutation({
	args: { token: v.string(), feedback: v.string() },
	returns: v.null(),
	handler: async (ctx, { token, feedback }) => {
		const confirmation = await findConfirmation(ctx, token);
		if (!confirmation?.usedAt || getConfirmationState(confirmation, Date.now()) === "expired") {
			throw new ConvexError("Lenken er ugyldig.");
		}
		const limit = await orderRateLimiter.limit(ctx, "jobListingOrderFeedback", {
			key: confirmation.tokenHash,
		});
		if (!limit.ok) throw new ConvexError("Prøv igjen om litt.");
		const trimmed = feedback.trim();
		if (!trimmed) throw new ConvexError("Skriv en tilbakemelding.");
		if (trimmed.length > FEEDBACK_MAX_LENGTH) {
			throw new ConvexError(`Tilbakemeldingen kan ha høyst ${FEEDBACK_MAX_LENGTH} tegn.`);
		}
		await ctx.db.patch(confirmation.orderId, { feedback: trimmed });
		return null;
	},
});

export const sendConfirmation = internalMutation({
	args: { token: v.string(), subject: v.string(), html: v.string() },
	returns: v.null(),
	handler: async (ctx, { token, ...content }) => {
		const confirmation = await findConfirmation(ctx, token);
		const order = confirmation && (await ctx.db.get(confirmation.orderId));
		if (!order) return;
		const { emailId } = await sendCompanyEmail(ctx, {
			...orderSender,
			...content,
			companyId: order.companyId,
			to: order.contact.email,
			idempotencyKey: `order-confirmation:${confirmation._id}`,
		});
		await ctx.db.patch(confirmation._id, { emailId });
	},
});

export const purgeUnconfirmed = internalMutation({
	args: { orderId: v.id("jobListingOrders") },
	returns: v.null(),
	handler: async (ctx, { orderId }) => {
		const order = await ctx.db.get(orderId);
		if (order?.status !== "awaiting_email") return;
		const confirmations = await ctx.db
			.query("jobListingOrderConfirmations")
			.withIndex("by_orderId", (q) => q.eq("orderId", orderId))
			.collect();
		const now = Date.now();
		if (confirmations.some((confirmation) => confirmation.expiresAt > now)) return;

		for (const { _id, emailId } of confirmations) {
			if (emailId) await removeEmail(ctx, emailId);
			await ctx.db.delete(_id);
		}
		for (const item of await listOrderItems(ctx, orderId)) await ctx.db.delete(item._id);
		await ctx.db.delete(orderId);
		await dropUnclaimedAddress(ctx, order.billing?.addressId);
		await deleteUnreferencedLogo(ctx, order.newCompany?.logo);
		await deleteUnreferencedLogo(ctx, order.companyChanges?.logo);
	},
});

export const emailContext = internalQuery({
	args: { orderId: v.id("jobListingOrders") },
	returns: v.union(
		v.null(),
		v.object({
			orderId: v.id("jobListingOrders"),
			confirmedAt: v.optional(v.number()),
			decidedAt: v.optional(v.number()),
			companyId: v.optional(v.id("companies")),
			reference: v.string(),
			status: v.string(),
			companyName: v.string(),
			productName: v.string(),
			quantity: v.number(),
			priceOre: v.number(),
			contact: orderContact,
			rejectionReason: v.optional(v.string()),
			updateRequested: v.boolean(),
			listings: v.array(
				v.object({
					title: v.string(),
					jobListingId: v.optional(v.id("jobListings")),
				}),
			),
		}),
	),
	handler: async (ctx, { orderId }) => {
		const order = await ctx.db.get(orderId);
		if (!order) return null;
		const items = await listOrderItems(ctx, orderId);
		return {
			orderId,
			confirmedAt: order.confirmedAt,
			decidedAt: order.decidedAt,
			companyId: order.companyId,
			reference: order.reference,
			status: order.status,
			companyName: await findOrderCompanyName(ctx, order),
			productName: order.productName,
			quantity: order.quantity,
			priceOre: order.priceOre,
			contact: order.contact,
			rejectionReason: order.rejectionReason,
			updateRequested: order.companyChanges !== undefined,
			listings: items.map(({ title, jobListingId }) => ({ title, jobListingId })),
		};
	},
});
