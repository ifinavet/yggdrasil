import { buildInvoicePath } from "@workspace/shared/constants/urls";
import { formatNokFromOre } from "@workspace/shared/products";
import { formatDay, getOsloDay } from "@workspace/shared/time";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { isAdmin } from "../../auth/accessRights";
import type { QueryCtx } from "../../functions";
import { loadInvoiceOrder, resolveInvoice } from "../../invoicing/details";
import {
	type Action,
	dateInput,
	defineAction,
	filterByName,
	listValues,
	requireMatch,
} from "./define";
import { companyInput } from "./targets";

const MAX_INVOICES = 500;
const { admin } = api.invoicing;

type Status = Doc<"invoices">["status"];

const invoiceTarget = {
	company: companyInput,
	serviceDate: dateInput
		.optional()
		.describe("Datoen for leveransen (serviceAt). Bruk den når bedriften har flere fakturaer."),
};

async function loadCandidates(ctx: QueryCtx, statuses: readonly Status[]) {
	const invoices = await Promise.all(
		statuses.map((status) =>
			ctx.db
				.query("invoices")
				.withIndex("by_status_and_serviceAt", (q) => q.eq("status", status))
				.order("desc")
				.take(MAX_INVOICES),
		),
	);
	return await Promise.all(
		invoices.flat().map(async (invoice) => {
			const { company, orderedName } = await loadInvoiceOrder(ctx, invoice.source);
			return {
				invoice,
				names: [company?.name, orderedName, invoice.sentDetails?.customer.name].filter(
					(name) => name !== undefined,
				),
			};
		}),
	);
}

async function findInvoice(
	ctx: QueryCtx,
	{ company, serviceDate }: { company: string; serviceDate?: string },
	statuses: readonly Status[],
) {
	const candidates = await loadCandidates(ctx, statuses);
	const { invoice, names } = requireMatch(
		filterByName(
			candidates.filter(
				({ invoice }) => !serviceDate || getOsloDay(invoice.serviceAt) === serviceDate,
			),
			(candidate) => candidate.names,
			company,
		),
		(candidate) => `${candidate.names[0]}, levert ${getOsloDay(candidate.invoice.serviceAt)}`,
		"Fant ingen slik faktura. Se dem i get_invoices.",
	);
	const preview = await resolveInvoice(ctx, invoice);
	const details = preview.kind === "ready" ? preview.details : undefined;
	return {
		invoiceId: invoice._id,
		path: buildInvoicePath(invoice._id),
		summary: {
			Bedrift: details?.customer.name ?? names[0],
			Gjelder: details?.invoiceText,
			Levert: formatDay(getOsloDay(invoice.serviceAt), "long"),
			"Beløp uten mva": details && formatNokFromOre(details.line.unitPrice),
		},
	};
}

export const markSent: Action = defineAction({
	description:
		"Merk en faktura som sendt. Bruk den bare når brukeren sier at fakturaen er sendt til bedriften, for Bifrost sender den ikke.",
	input: z.object(invoiceTarget),
	isAllowed: isAdmin,
	plan: async (ctx, target) => {
		const { invoiceId, path, summary } = await findInvoice(ctx, target, ["pending", "cancelled"]);
		return {
			title: "Merk fakturaen som sendt",
			changes: listValues(summary),
			path,
			save: () => ctx.runMutation(admin.markSent, { invoiceId }),
		};
	},
});

export const markUnsent: Action = defineAction({
	description: "Åpne en faktura igjen når den er merket som sendt ved en feil.",
	input: z.object(invoiceTarget),
	isAllowed: isAdmin,
	plan: async (ctx, target) => {
		const { invoiceId, path, summary } = await findInvoice(ctx, target, ["sent"]);
		return {
			title: "Merk fakturaen som ikke sendt",
			changes: listValues(summary),
			path,
			save: () => ctx.runMutation(admin.markUnsent, { invoiceId }),
		};
	},
});

export const cancel: Action = defineAction({
	destructiveLabel: "Avbryt fakturaen",
	description:
		"Avbryt en faktura som ikke skal sendes. Den kan fortsatt merkes som sendt senere, hvis det likevel blir aktuelt.",
	input: z.object(invoiceTarget),
	isAllowed: isAdmin,
	plan: async (ctx, target) => {
		const { invoiceId, path, summary } = await findInvoice(ctx, target, ["pending"]);
		return {
			title: "Avbryt fakturaen",
			changes: listValues(summary),
			path,
			save: () => ctx.runMutation(admin.cancel, { invoiceId }),
		};
	},
});
