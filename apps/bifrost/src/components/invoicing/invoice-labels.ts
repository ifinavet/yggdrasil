import type { api } from "@workspace/backend/convex/api";
import { getSemesterOrder, INVOICE_START } from "@workspace/shared/insight";
import {
	buildSemesterKey,
	listPreviousSemesters,
	type SemesterRef,
} from "@workspace/shared/products";
import { getEventSemester, getLatestSemester } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";

export type InvoiceSummary = FunctionReturnType<typeof api.invoicing.admin.list>["page"][number];

export const KIND_LABELS: Record<InvoiceSummary["kind"], string> = {
	jobListingOrder: "Stillingsannonser",
	companyApplication: "Arrangement",
};

export const INVOICE_VIEWS = [
	{ key: "ready", label: "Klar", emptyText: "Ingen fakturaer å sende" },
	{ key: "upcoming", label: "Kommer", emptyText: "Ingen kommende fakturaer" },
	{ key: "sent", label: "Sendt", emptyText: "Ingen sendte fakturaer" },
] as const;

export type InvoiceView = (typeof INVOICE_VIEWS)[number]["key"] | "cancelled";

export function parseInvoiceView(value: string | null): InvoiceView {
	if (value === "cancelled") return value;
	return INVOICE_VIEWS.find(({ key }) => key === value)?.key ?? "ready";
}

export function groupPending(invoices: readonly InvoiceSummary[], now: number) {
	const isUpcoming = (invoice: InvoiceSummary) => invoice.serviceAt > now && !invoice.issue;
	return {
		ready: invoices.filter((invoice) => !isUpcoming(invoice)),
		upcoming: invoices.filter(isUpcoming),
	};
}

export function isInvoiceSendable(invoice: InvoiceSummary, now: number) {
	return invoice.status === "pending" && invoice.serviceAt <= now && !invoice.issue;
}

export function sumInvoices(invoices: readonly InvoiceSummary[]) {
	return invoices.reduce((total, invoice) => total + (invoice.amountOre ?? 0), 0);
}

export function sumInvoicesByProduct(invoices: readonly InvoiceSummary[]) {
	const totals = new Map<string | null, number>();
	for (const { product, amountOre } of invoices) {
		if (!amountOre) continue;
		const name = product?.name ?? null;
		totals.set(name, (totals.get(name) ?? 0) + amountOre);
	}
	return [...totals]
		.map(([name, ore]) => ({ name, ore }))
		.sort((a, b) => b.ore - a.ore || (a.name ?? "").localeCompare(b.name ?? "", "nb"));
}

export function listInvoiceSemesters(now: number): SemesterRef[] {
	const latest = getEventSemester(now);
	const first = getEventSemester(INVOICE_START);
	return listPreviousSemesters(latest, getSemesterOrder(latest) - getSemesterOrder(first) + 1);
}

export function selectInvoiceSemester(
	key: string | null,
	semesters: readonly SemesterRef[],
	now: number,
): SemesterRef {
	const requested = semesters.find((semester) => buildSemesterKey(semester) === key);
	return requested ?? getLatestSemester(now);
}
