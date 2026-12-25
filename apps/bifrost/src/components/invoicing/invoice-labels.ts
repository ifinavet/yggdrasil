import type { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";

export type InvoiceSummary = FunctionReturnType<typeof api.invoicing.admin.list>["page"][number];

export const KIND_LABELS: Record<InvoiceSummary["kind"], string> = {
	jobListingOrder: "Stillingsannonser",
	companyApplication: "Arrangement",
};

export function groupPending(invoices: InvoiceSummary[], now = Date.now()) {
	return {
		ready: invoices.filter((invoice) => invoice.serviceAt <= now && !invoice.issue),
		blocked: invoices.filter((invoice) => Boolean(invoice.issue)),
		upcoming: invoices.filter((invoice) => invoice.serviceAt > now && !invoice.issue),
	};
}

export function formatInvoiceDate(timestamp: number) {
	return formatOsloDate(timestamp, DATE_PATTERNS.numericDate);
}
