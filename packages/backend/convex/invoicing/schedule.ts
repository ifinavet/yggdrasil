import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { InvoiceSource } from "./schema";

export function getSourceKey(source: InvoiceSource): string {
	return source.kind === "jobListingOrder"
		? `jobListingOrder:${source.orderId}`
		: `companyApplication:${source.applicationId}`;
}

export function invoiceFor(
	ctx: QueryCtx | MutationCtx,
	source: InvoiceSource,
): Promise<Doc<"invoices"> | null> {
	return ctx.db
		.query("invoices")
		.withIndex("by_sourceKey", (q) => q.eq("sourceKey", getSourceKey(source)))
		.unique();
}

export async function scheduleInvoice(
	ctx: MutationCtx,
	source: InvoiceSource,
	serviceAt: number,
	options?: { keepManualCancellation: boolean },
): Promise<void> {
	const existing = await invoiceFor(ctx, source);
	if (!existing) {
		await ctx.db.insert("invoices", {
			source,
			sourceKey: getSourceKey(source),
			serviceAt,
			status: "pending",
		});
		return;
	}
	if (existing.status === "sent") return;
	if (
		options?.keepManualCancellation &&
		existing.status === "cancelled" &&
		!existing.cancelledForSponsor
	) {
		await ctx.db.patch(existing._id, { serviceAt });
		return;
	}
	await ctx.db.patch(existing._id, {
		serviceAt,
		status: "pending",
		cancelledForSponsor: undefined,
	});
}

export async function cancelInvoice(
	ctx: MutationCtx,
	source: InvoiceSource,
	reason?: "sponsor",
): Promise<void> {
	const existing = await invoiceFor(ctx, source);
	if (existing?.status === "pending")
		await ctx.db.patch(existing._id, {
			status: "cancelled",
			cancelledForSponsor: reason === "sponsor" || undefined,
		});
}
