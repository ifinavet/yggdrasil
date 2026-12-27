import { DEFAULT_VAT_RATE } from "@workspace/shared/products";
import { invoiceBilling } from "@workspace/shared/semester/billing";
import { osloToday } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { sponsorStatus } from "../companies/sponsorship";
import type { QueryCtx } from "../functions";
import { findProduct } from "../products/helpers";
import { findCompanyProfile } from "../semesterPlanning/applications/helper";
import type { InvoiceDetails } from "./schema";

export type InvoiceResolution =
	| { kind: "ready"; details: InvoiceDetails; serviceAt: number }
	| { kind: "cancel" }
	| { kind: "fail"; error: string }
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
	return {
		kind: "ready",
		serviceAt: invoice.serviceAt,
		details: {
			customer: {
				name: company.registryName ?? company.name,
				organizationNumber: String(company.orgNumber),
				email: order.billing?.email ?? company.billing?.email,
				billingDetails: order.billing?.address ?? company.billing?.address,
				ehfInvoice: order.ehfInvoice,
			},
			invoiceText: `${order.productName}, bestilling ${order.reference}`,
			yourReference: order.billing?.reference || company.billing?.reference,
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
	const sponsor = sponsorStatus(host, event.eventStart);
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
	const product = event.product
		? await ctx.db.get(event.product.productId)
		: await findProduct(ctx, application);
	const unitPrice = event.product?.unitPriceOre ?? product?.unitPriceOre;
	if (!product || unitPrice === undefined) {
		return { kind: "fail", error: "Arrangementet mangler et produkt med pris." };
	}
	const company = await findCompanyProfile(ctx, application);
	const billing = invoiceBilling(application.billing, company?.billing);
	return {
		kind: "ready",
		serviceAt: event.eventStart,
		details: {
			customer: {
				name: application.registry.name,
				organizationNumber: application.orgNumber,
				email: billing?.email,
				billingDetails: billing?.address,
				ehfInvoice: application.billing.ehfInvoice,
			},
			invoiceText: `${event.title}, ${osloToday(event.eventStart)}`,
			yourReference: billing?.reference || undefined,
			line: {
				description: event.product?.name ?? product.name,
				unitPrice,
				vatRate: event.product?.vatRate ?? product.vatRate,
			},
		},
	};
}
