import { buildInvoicePath, FINANCE_PATH } from "@workspace/shared/constants/urls";
import { matchesSearch } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import { adminRoles } from "../../auth/accessRights";
import type { ActionCtx } from "../../functions";
import { defineLookup, type Lookup, type LookupResult } from "./define";

const MAX_INVOICES = 100;
const MAX_WHOLE = 5;
const ACCESS_NOTICE = "Bare administratorer har tilgang til fakturaene i Bifrost.";
const CHANNEL_NOTICE =
	"Fakturaene vises ikke i en kanal fordi andre kan lese den. Be brukeren spørre i en direktemelding til deg eller i Spør Odin.";
const STATUS_TITLES = {
	pending: "Fakturaer som ikke er sendt",
	sent: "Sendte fakturaer",
	cancelled: "Avbrutte fakturaer",
};

type Summary = FunctionReturnType<typeof api.invoicing.admin.list>["page"][number];

const describeSummary = (invoice: Summary) => ({
	invoiceId: invoice._id,
	...pick(invoice, ["companyName", "invoiceText", "serviceAt", "sentAt", "amountOre", "issue"]),
	product: invoice.product?.name,
});

async function findCompanyInvoices(ctx: ActionCtx, status: Summary["status"], company: string) {
	const matches: Summary[] = [];
	let cursor: string | null = null;
	let isDone = false;
	while (!isDone && matches.length < MAX_WHOLE) {
		const result: FunctionReturnType<typeof api.invoicing.admin.list> = await ctx.runQuery(
			api.invoicing.admin.list,
			{ status, paginationOpts: { numItems: MAX_INVOICES, cursor } },
		);
		matches.push(...result.page.filter(({ companyName }) => matchesSearch([companyName], company)));
		cursor = result.continueCursor;
		isDone = result.isDone;
	}
	return await Promise.all(matches.slice(0, MAX_WHOLE).map((invoice) => loadWhole(ctx, invoice)));
}

async function loadWhole(ctx: ActionCtx, invoice: Summary): Promise<LookupResult> {
	const found = await ctx.runQuery(api.invoicing.admin.get, { invoiceId: invoice._id });
	const details = found?.preview.kind === "ready" ? found.preview.details : undefined;
	return {
		title: `Faktura til ${invoice.companyName}`,
		path: buildInvoicePath(invoice._id),
		data: {
			...describeSummary(invoice),
			status: invoice.status,
			...(details && {
				...pick(details, ["customer", "yourReference", "comment"]),
				description: details.line.description,
				vatPercent: details.line.vatRate,
			}),
		},
	};
}

export const invoices: Lookup = defineLookup({
	description:
		"Hent fakturaene til bedriftene, med beløp uten mva, dato for leveransen og hva som eventuelt mangler (issue). Med company får du også fakturaadressen, referansen og organisasjonsnummeret. serviceAt er når leveransen skjer, og fakturaen kan ikke merkes som sendt før det. Selve fakturaen sendes utenfor Bifrost, og her merkes den bare. invoiceId bruker du bare i handlinger, og skriver den aldri i svaret.",
	input: z.object({
		status: z
			.enum(["pending", "sent", "cancelled"])
			.default("pending")
			.describe("pending = ikke sendt, sent = sendt, cancelled = avbrutt."),
		company: z.string().trim().min(1).max(200).optional().describe("Navnet på bedriften."),
	}),
	find: async (ctx, { status, company }, isChannel) => {
		if (isChannel) return CHANNEL_NOTICE;
		if (!(await ctx.runQuery(api.auth.accessRights.checkRights, { right: [...adminRoles] })))
			return ACCESS_NOTICE;
		if (company) return await findCompanyInvoices(ctx, status, company);
		const { page, isDone } = await ctx.runQuery(api.invoicing.admin.list, {
			status,
			paginationOpts: { numItems: MAX_INVOICES, cursor: null },
		});
		if (page.length === 0) return [];
		return {
			title: STATUS_TITLES[status],
			path: FINANCE_PATH,
			data: [{ shown: page.length, hasMore: !isDone }, ...page.map(describeSummary)],
		};
	},
});
