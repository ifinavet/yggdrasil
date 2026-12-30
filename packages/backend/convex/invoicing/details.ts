import { DEFAULT_VAT_RATE } from "@workspace/shared/products";
import { getOsloDay } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { resolveBilling } from "../companies/billingAddresses";
import { getSponsorStatus } from "../companies/sponsorship";
import type { QueryCtx } from "../functions";
import { findProduct } from "../products/helpers";
import type { InvoiceDetails, InvoiceSource } from "./schema";

type MissingSetting =
	{ kind: "product"; eventId: Id<"events"> } | { kind: "price"; productId: Id<"products"> };

export type InvoiceResolution =
	| { kind: "ready"; details: InvoiceDetails; serviceAt: number }
	| { kind: "cancel" }
	| { kind: "fail"; error: string; missing?: MissingSetting }
	| { kind: "reconcile"; error: string; company: { _id: Id<"companies">; name: string } };

export async function resolveInvoice(
	ctx: QueryCtx,
	invoice: Doc<"invoices">,
): Promise<InvoiceResolution> {
	if (invoice.status === "sent" && invoice.sentDetails) {
		return { kind: "ready", details: invoice.sentDetails, serviceAt: invoice.serviceAt };
	}

	return invoice.source.kind === "jobListingOrder"
		? resolveJobListingInvoice(ctx, invoice, invoice.source.orderId)
		: resolveEventInvoice(ctx, invoice, invoice.source.applicationId);
}

async function findEventProduct(
	ctx: QueryCtx,
	application: Doc<"companyApplications">,
	event: Doc<"events"> | null,
) {
	return event?.product
		? await ctx.db.get(event.product.productId)
		: await findProduct(ctx, application);
}

export type InvoiceOrder = {
	company: Doc<"companies"> | null;
	orderedName: string;
	product: Doc<"products"> | null;
};

export async function loadInvoiceOrder(
	ctx: QueryCtx,
	source: InvoiceSource,
): Promise<InvoiceOrder> {
	if (source.kind === "jobListingOrder") {
		const order = await ctx.db.get(source.orderId);
		if (!order) return { company: null, orderedName: "", product: null };
		return {
			company: order.companyId ? await ctx.db.get(order.companyId) : null,
			orderedName: order.newCompany?.displayName ?? "",
			product: await ctx.db.get(order.productId),
		};
	}
	const application = await ctx.db.get(source.applicationId);
	if (!application) return { company: null, orderedName: "", product: null };
	const event = application.eventId ? await ctx.db.get(application.eventId) : null;
	return {
		company: event && (await ctx.db.get(event.hostingCompany)),
		orderedName: application.registry.name,
		product: await findEventProduct(ctx, application, event),
	};
}

async function resolveJobListingInvoice(
	ctx: QueryCtx,
	invoice: Doc<"invoices">,
	orderId: Id<"jobListingOrders">,
): Promise<InvoiceResolution> {
	const order = await ctx.db.get(orderId);
	if (order?.status !== "published" || !order.companyId) return { kind: "cancel" };
	const company = await ctx.db.get(order.companyId);
	if (!company) return { kind: "fail", error: "Fant ikke bedriften til bestillingen." };
	const product = await ctx.db.get(order.productId);
	const billing = await resolveBilling(ctx, order.billing);
	return {
		kind: "ready",
		serviceAt: invoice.serviceAt,
		details: {
			customer: {
				name: company.registryName ?? company.name,
				organizationNumber: String(company.orgNumber),
				email: billing.email,
				billingDetails: billing.address,
				ehfInvoice: order.ehfInvoice,
			},
			invoiceText: `${order.productName}, bestilling ${order.reference}`,
			yourReference: billing.reference,
			comment: order.note?.trim() || undefined,
			line: {
				description: `${order.productName} (${order.quantity} stk.)`,
				unitPrice: order.priceOre,
				vatRate: order.vatRate ?? product?.vatRate ?? DEFAULT_VAT_RATE,
			},
		},
	};
}

async function resolveEventInvoice(
	ctx: QueryCtx,
	invoice: Doc<"invoices">,
	applicationId: Id<"companyApplications">,
): Promise<InvoiceResolution> {
	const application = await ctx.db.get(applicationId);
	const event = application?.eventId ? await ctx.db.get(application.eventId) : null;
	if (application?.status !== "confirmed" || !event) return { kind: "cancel" };
	const host = await ctx.db.get(event.hostingCompany);
	const sponsor = getSponsorStatus(host, event.eventStart);
	if (sponsor === "exempt") return { kind: "cancel" };
	if (!host) {
		return invoice.cancelledForSponsor
			? { kind: "cancel" }
			: { kind: "fail", error: "Fant ikke bedriften som holdt arrangementet." };
	}
	if (sponsor === "reconcile") {
		return {
			kind: "reconcile",
			error: "Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
			company: { _id: host._id, name: host.name },
		};
	}
	if (invoice.cancelledForSponsor) return { kind: "cancel" };
	const product = await findEventProduct(ctx, application, event);
	const unitPrice = event.product?.unitPriceOre ?? product?.unitPriceOre;
	if (!product || unitPrice === undefined) {
		return {
			kind: "fail",
			error: "Arrangementet mangler et produkt med pris.",
			missing: product
				? { kind: "price", productId: product._id }
				: { kind: "product", eventId: event._id },
		};
	}
	const billing = await resolveBilling(ctx, application.billing);
	return {
		kind: "ready",
		serviceAt: event.eventStart,
		details: {
			customer: {
				name: application.registry.name,
				organizationNumber: application.orgNumber,
				email: billing.email,
				billingDetails: billing.address,
				ehfInvoice: application.billing.ehfInvoice,
			},
			invoiceText: `${event.title}, ${getOsloDay(event.eventStart)}`,
			yourReference: billing.reference,
			line: {
				description: event.product?.name ?? product.name,
				unitPrice,
				vatRate: event.product?.vatRate ?? product.vatRate,
			},
		},
	};
}
