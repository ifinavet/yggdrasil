import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { resolveLogoUrl } from "../companies/helper";
import { mutation, type QueryCtx, query } from "../functions";
import { productCategory } from "../products/schema";
import {
	type InvoiceOrder,
	type InvoiceResolution,
	loadInvoiceOrder,
	resolveInvoice,
} from "./details";
import { invoiceDetails, invoiceStatus } from "./schema";

const invoiceSummary = v.object({
	_id: v.id("invoices"),
	kind: v.union(v.literal("jobListingOrder"), v.literal("companyApplication")),
	companyName: v.string(),
	logoUrl: v.union(v.string(), v.null()),
	product: v.union(
		v.object({ _id: v.id("products"), name: v.string(), category: productCategory }),
		v.null(),
	),
	invoiceText: v.optional(v.string()),
	serviceAt: v.number(),
	status: invoiceStatus,
	cancelledForSponsor: v.optional(v.boolean()),
	sentAt: v.optional(v.number()),
	amountOre: v.optional(v.number()),
	issue: v.optional(v.string()),
});

const invoicePreview = v.union(
	v.object({ kind: v.literal("ready"), details: invoiceDetails, serviceAt: v.number() }),
	v.object({ kind: v.literal("cancel") }),
	v.object({
		kind: v.literal("fail"),
		error: v.string(),
		missing: v.optional(
			v.union(
				v.object({ kind: v.literal("product"), eventId: v.id("events") }),
				v.object({ kind: v.literal("price"), productId: v.id("products") }),
			),
		),
	}),
	v.object({
		kind: v.literal("reconcile"),
		error: v.string(),
		company: v.object({ _id: v.id("companies"), name: v.string() }),
	}),
);

async function summarizeInvoice(
	ctx: QueryCtx,
	invoice: Doc<"invoices">,
	resolution: InvoiceResolution,
	{ company, orderedName, product }: InvoiceOrder,
) {
	let issue: string | undefined;
	if (resolution.kind === "fail" || resolution.kind === "reconcile") issue = resolution.error;
	else if (resolution.kind === "cancel" && invoice.status === "pending") {
		issue = "Grunnlaget er ikke lenger aktivt.";
	}
	return {
		_id: invoice._id,
		kind: invoice.source.kind,
		companyName:
			company?.name ??
			(invoice.status === "sent" && resolution.kind === "ready"
				? resolution.details.customer.name
				: orderedName),
		logoUrl: company && (await resolveLogoUrl(ctx, company)),
		product: product && { _id: product._id, name: product.name, category: product.category },
		invoiceText: resolution.kind === "ready" ? resolution.details.invoiceText : undefined,
		serviceAt: resolution.kind === "ready" ? resolution.serviceAt : invoice.serviceAt,
		status: invoice.status,
		cancelledForSponsor: invoice.cancelledForSponsor,
		sentAt: invoice.sentAt,
		amountOre: resolution.kind === "ready" ? resolution.details.line.unitPrice : undefined,
		issue,
	};
}

export const list = query({
	args: {
		status: invoiceStatus,
		service: v.optional(v.object({ start: v.number(), end: v.number() })),
		paginationOpts: paginationOptsValidator,
	},
	returns: paginationResultValidator(invoiceSummary),
	handler: async (ctx, { status, service, paginationOpts }) => {
		await requireRole(ctx, adminRoles);
		const page = await ctx.db
			.query("invoices")
			.withIndex("by_status_and_serviceAt", (q) => {
				const statusQuery = q.eq("status", status);
				return service
					? statusQuery.gte("serviceAt", service.start).lt("serviceAt", service.end)
					: statusQuery;
			})
			.order(status === "pending" ? "asc" : "desc")
			.paginate(paginationOpts);
		return {
			...page,
			page: await Promise.all(
				page.page.map(async (invoice) => {
					const [resolution, order] = await Promise.all([
						resolveInvoice(ctx, invoice),
						loadInvoiceOrder(ctx, invoice.source),
					]);
					return await summarizeInvoice(ctx, invoice, resolution, order);
				}),
			),
		};
	},
});

export const get = query({
	args: { invoiceId: v.id("invoices") },
	returns: v.union(
		v.null(),
		v.object({
			invoice: invoiceSummary,
			preview: invoicePreview,
			companyId: v.optional(v.id("companies")),
		}),
	),
	handler: async (ctx, { invoiceId }) => {
		await requireRole(ctx, adminRoles);
		const invoice = await ctx.db.get(invoiceId);
		if (!invoice) return null;
		const resolution = await resolveInvoice(ctx, invoice);
		const order = await loadInvoiceOrder(ctx, invoice.source);
		return {
			invoice: await summarizeInvoice(ctx, invoice, resolution, order),
			preview: resolution,
			companyId: order.company?._id,
		};
	},
});

export const markSent = mutation({
	args: { invoiceId: v.id("invoices") },
	returns: v.null(),
	handler: async (ctx, { invoiceId }) => {
		const user = await requireRole(ctx, adminRoles);
		const invoice = await ctx.db.get(invoiceId);
		if (!invoice || invoice.status === "sent")
			throw new ConvexError("Fakturaen er ikke klar til merking.");
		const resolution = await resolveInvoice(ctx, invoice);
		if (resolution.kind === "reconcile") throw new ConvexError(resolution.error);
		if (resolution.kind !== "ready") throw new ConvexError("Fakturagrunnlaget må være komplett.");
		if (resolution.serviceAt > Date.now()) {
			throw new ConvexError("Leveransen må være fullført før fakturaen kan merkes som sendt.");
		}
		const now = Date.now();
		await ctx.db.patch(invoiceId, {
			status: "sent",
			cancelledBeforeSent: invoice.status === "cancelled" || undefined,
			serviceAt: resolution.serviceAt,
			sentAt: now,
			sentBy: user._id,
			sentDetails: resolution.details,
			everSentAt: invoice.everSentAt ?? now,
		});
		return null;
	},
});

export const markUnsent = mutation({
	args: { invoiceId: v.id("invoices") },
	returns: v.null(),
	handler: async (ctx, { invoiceId }) => {
		await requireRole(ctx, adminRoles);
		const invoice = await ctx.db.get(invoiceId);
		if (invoice?.status !== "sent") throw new ConvexError("Bare sendte fakturaer kan åpnes igjen.");
		await ctx.db.patch(invoiceId, {
			status: invoice.cancelledBeforeSent ? "cancelled" : "pending",
			cancelledBeforeSent: undefined,
			sentAt: undefined,
			sentBy: undefined,
			sentDetails: undefined,
		});
		return null;
	},
});

export const cancel = mutation({
	args: { invoiceId: v.id("invoices") },
	returns: v.null(),
	handler: async (ctx, { invoiceId }) => {
		await requireRole(ctx, adminRoles);
		const invoice = await ctx.db.get(invoiceId);
		if (invoice?.status !== "pending") {
			throw new ConvexError("Bare fakturaer som ikke er sendt kan avbrytes.");
		}
		await ctx.db.patch(invoiceId, { status: "cancelled" });
		return null;
	},
});
