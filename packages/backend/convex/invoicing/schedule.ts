import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import type { InvoiceSource } from "./schema";

export function getSourceKey(source: InvoiceSource): string {
	return source.kind === "jobListingOrder"
		? `jobListingOrder:${source.orderId}`
		: `companyApplication:${source.applicationId}`;
}

export function findInvoice(
	ctx: QueryCtx | MutationCtx,
	source: InvoiceSource,
): Promise<Doc<"invoices"> | null> {
	return ctx.db
		.query("invoices")
		.withIndex("by_sourceKey", (q) => q.eq("sourceKey", getSourceKey(source)))
		.unique();
}

type ScheduleOptions = { keepCancelled: "manual" | "all" };

export async function scheduleInvoice(
	ctx: MutationCtx,
	source: InvoiceSource,
	serviceAt: number,
	options?: ScheduleOptions,
): Promise<void> {
	const existing = await findInvoice(ctx, source);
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
	const isCancelledKept =
		options?.keepCancelled === "all" ||
		(options?.keepCancelled === "manual" && !existing.cancelledForSponsor);
	if (existing.status === "cancelled" && isCancelledKept) {
		await ctx.db.patch(existing._id, { serviceAt });
		return;
	}
	await ctx.db.patch(existing._id, {
		serviceAt,
		status: "pending",
		cancelledForSponsor: undefined,
	});
}

export async function cancelInvoice(ctx: MutationCtx, source: InvoiceSource): Promise<void> {
	const existing = await findInvoice(ctx, source);
	if (existing?.status === "pending") await ctx.db.patch(existing._id, { status: "cancelled" });
}

export async function exemptInvoice(
	ctx: MutationCtx,
	source: InvoiceSource,
	serviceAt: number,
	options?: { newEvent: true },
): Promise<void> {
	const existing = await findInvoice(ctx, source);
	if (!existing || existing.status === "sent") return;
	const canExempt = existing.status === "pending" || options?.newEvent;
	await ctx.db.patch(existing._id, {
		serviceAt,
		...(canExempt && { status: "cancelled", cancelledForSponsor: true }),
	});
}
