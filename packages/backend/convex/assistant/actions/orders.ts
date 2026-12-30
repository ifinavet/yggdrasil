import {
	LISTING_FIELD_LABELS,
	MAX_LISTING_TEASER_LENGTH,
	REJECTION_MAX_LENGTH,
} from "@workspace/shared/job-listing-orders";
import { renderMarkdown } from "@workspace/shared/markdown";
import { formatNokFromOre } from "@workspace/shared/products";
import { formatDay } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { findPendingUpdate } from "../../jobListingOrders/admin";
import { findOrderCompanyName, listOrderItems } from "../../jobListingOrders/orders";
import {
	type Action,
	buildTextInput,
	dateInput,
	defineAction,
	filterByName,
	getChange,
	listValues,
	requireMatch,
	requireNameMatch,
} from "./define";
import { formatHtml, getMarkdownChange } from "./targets";

const MAX_ORDERS = 50;
const ORDERS_PATH = "/job-listings";
const { admin } = api.jobListingOrders;

const isAllowed = () => true;

const orderInput = buildTextInput(200).describe(
	"Bedriftens navn eller referansen på bestillingen.",
);

async function findOrder(ctx: QueryCtx, query: string) {
	const confirmedOrders = await ctx.db
		.query("jobListingOrders")
		.withIndex("by_status", (q) => q.eq("status", "confirmed"))
		.take(MAX_ORDERS);
	const orders = await Promise.all(
		confirmedOrders.map(async (row) => ({
			row,
			companyName: await findOrderCompanyName(ctx, row),
		})),
	);
	const formatOrder = ({ row, companyName }: (typeof orders)[number]) =>
		`${companyName}, referanse ${row.reference}`;
	const { row, companyName } = requireMatch(
		filterByName(
			orders,
			(entry) => [entry.companyName, entry.row.reference, formatOrder(entry)],
			query,
		),
		formatOrder,
		orders.length > 0
			? `Fant ikke bestillingen. Disse venter: ${orders.map(formatOrder).join("; ")}`
			: "Ingen bestillinger venter på svar.",
	);
	return { row, name: `${companyName} (${row.reference})` };
}

const listTitles = async (ctx: QueryCtx, { _id }: Doc<"jobListingOrders">) =>
	(await listOrderItems(ctx, _id)).map(({ title }) => title).join("\n");

const formatListing = (item: Doc<"jobListingOrderItems">) =>
	[
		item.title,
		`${LISTING_FIELD_LABELS.type}: ${item.type}`,
		`${LISTING_FIELD_LABELS.deadline}: ${formatDay(item.deadline, "long")}`,
		`${LISTING_FIELD_LABELS.applicationUrl}: ${item.applicationUrl}`,
		"",
		item.teaser,
		"",
		formatHtml(item.description),
	].join("\n");

const describeListings = async (ctx: QueryCtx, { _id }: Doc<"jobListingOrders">) =>
	(await listOrderItems(ctx, _id)).map((item, index) => ({
		label: `Annonse ${index + 1}`,
		to: formatListing(item),
	}));

const formatNewCompany = ({ newCompany }: Doc<"jobListingOrders">) =>
	newCompany && `${newCompany.displayName}\n\n${formatHtml(newCompany.description)}`;

export const approve: Action = defineAction({
	description:
		"Godkjenn en bestilling fra en bedrift. Annonsene publiseres, bedriften får e-post, og fakturaen legges i listen over fakturaer som skal sendes.",
	input: z.object({ order: orderInput }),
	isAllowed,
	plan: async (ctx, input) => {
		const { row, name } = await findOrder(ctx, input.order);
		return {
			title: `Publiser annonsene fra ${name} og send dem e-post`,
			changes: [
				...(await describeListings(ctx, row)),
				...listValues({
					"Ny bedrift opprettes": formatNewCompany(row),
					Pris: `${formatNokFromOre(row.priceOre)} uten mva`,
					"E-post til": row.contact.email,
					Faktura: "Legges i listen over fakturaer som skal sendes",
				}),
			],
			path: ORDERS_PATH,
			save: () => ctx.runMutation(admin.approve, { orderId: row._id }),
		};
	},
});

export const reject: Action = defineAction({
	destructiveLabel: "Avvis bestillingen",
	description: "Avvis en bestilling fra en bedrift. Bedriften får begrunnelsen på e-post.",
	input: z.object({
		order: orderInput,
		reason: buildTextInput(REJECTION_MAX_LENGTH).describe("Begrunnelsen bedriften får lese."),
	}),
	isAllowed,
	plan: async (ctx, input) => {
		const { row, name } = await findOrder(ctx, input.order);
		return {
			title: `Avvis bestillingen fra ${name} og send dem e-post`,
			changes: listValues({
				Annonser: await listTitles(ctx, row),
				Begrunnelse: input.reason,
				"E-post til": row.contact.email,
				"Endret bedriftsinformasjon": (await findPendingUpdate(ctx, row._id))
					? "Avvises også"
					: undefined,
			}),
			path: ORDERS_PATH,
			save: () => ctx.runMutation(admin.reject, { orderId: row._id, reason: input.reason }),
		};
	},
});

export const updateListing: Action = defineAction({
	description:
		"Rett en annonse i en bestilling før den godkjennes. Ta bare med det som skal endres.",
	input: z.object({
		order: orderInput,
		listing: buildTextInput(200).describe("Tittelen annonsen har nå."),
		title: buildTextInput(200).optional(),
		teaser: buildTextInput(MAX_LISTING_TEASER_LENGTH).optional(),
		description: buildTextInput(20_000).optional().describe("Hele annonseteksten i markdown."),
		applicationUrl: z.url({ protocol: /^https?$/ }).optional(),
		deadline: dateInput.optional(),
		type: buildTextInput(40).optional(),
	}),
	isAllowed,
	plan: async (ctx, { order, listing, description, ...edits }) => {
		const { row, name } = await findOrder(ctx, order);
		const items = await listOrderItems(ctx, row._id);
		const item = requireNameMatch(
			items,
			({ title }) => title,
			listing,
			`Fant ikke annonsen. Bestillingen har ${items.map(({ title }) => title).join(", ")}.`,
		);
		const currentFields = pick(item, ["title", "teaser", "applicationUrl", "deadline", "type"]);
		const fields = { ...currentFields, ...edits };
		const fieldNames = Object.keys(currentFields) as (keyof typeof currentFields)[];
		return {
			title: `Rett annonsen ${item.title} fra ${name}`,
			changes: [
				...fieldNames.flatMap((name) =>
					getChange(
						LISTING_FIELD_LABELS[name],
						name === "deadline" ? formatDay(currentFields.deadline, "long") : currentFields[name],
						name === "deadline" ? formatDay(fields.deadline, "long") : fields[name],
					),
				),
				...getMarkdownChange(LISTING_FIELD_LABELS.description, item.description, description),
			],
			path: ORDERS_PATH,
			save: () =>
				ctx.runMutation(admin.updateItem, {
					itemId: item._id,
					...fields,
					description: description ? renderMarkdown(description) : item.description,
				}),
		};
	},
});

export const decideCompanyUpdate: Action = defineAction({
	description:
		"Godkjenn eller avvis endringen i navn, beskrivelse eller logo som en bedrift ba om i bestillingen.",
	input: z.object({ order: orderInput, isApproved: z.boolean() }),
	isAllowed,
	plan: async (ctx, input) => {
		const { row, name } = await findOrder(ctx, input.order);
		const requests = await ctx.db
			.query("companyUpdateRequests")
			.withIndex("by_orderId", (q) => q.eq("orderId", row._id))
			.take(10);
		const request = requests.find(({ status }) => status === "pending");
		if (!request) throw new ConvexError("Bedriften har ikke bedt om noen endring som venter.");
		const company = await ctx.db.get(request.companyId);
		const { displayName, description, logo } = request.changes;
		return {
			title: `${input.isApproved ? "Godkjenn" : "Avvis"} endringen fra ${name}`,
			changes: input.isApproved
				? [
						...getChange("Navn", company?.name, displayName),
						...getChange(
							"Beskrivelse",
							company ? formatHtml(company.description) : undefined,
							description && formatHtml(description),
						),
						...(logo ? [{ label: "Logo", to: "Ny logo" }] : []),
					]
				: listValues({
						"Navn som avvises": displayName,
						"Beskrivelse som avvises": description && formatHtml(description),
						"Logo som avvises": logo && "Ny logo",
					}),
			path: ORDERS_PATH,
			save: () =>
				ctx.runMutation(admin.decideUpdate, { requestId: request._id, approve: input.isApproved }),
		};
	},
});
