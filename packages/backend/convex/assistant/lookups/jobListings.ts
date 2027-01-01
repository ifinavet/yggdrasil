import { matchesSearch } from "@workspace/shared/utils";
import { omit, pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import { isArchivedListing } from "../../events/archive/helper";
import type { ActionCtx } from "../../functions";
import { formatHtml } from "../actions/targets";
import { defineLookup, type Lookup, type LookupResult } from "./define";

const MAX_LISTED = 60;
const MAX_SEARCHED = 500;
const MAX_WHOLE = 3;
const LISTINGS_PATH = "/job-listings";
const CHANNEL_NOTICE =
	"Telefonnummer og faktura er utelatt fordi andre kan lese kanalen. Brukeren får dem i en direktemelding til deg eller i Spør Odin.";

async function listAll(ctx: ActionCtx): Promise<LookupResult[]> {
	const [listings, orders] = await Promise.all([
		ctx.runQuery(api.jobListings.queries.getAll, { n: MAX_LISTED }),
		ctx.runQuery(api.jobListingOrders.admin.listPending, {}),
	]);
	const foundListings = {
		title: "Stillingsannonser",
		path: LISTINGS_PATH,
		data: listings.map((listing) => ({
			...pick(listing, ["title", "companyName", "type", "deadline", "published"]),
			...(isArchivedListing(listing) && { archived: true }),
		})),
	};
	if (orders.length === 0) return [foundListings];
	return [
		foundListings,
		{
			title: "Bestillinger som venter på svar",
			path: LISTINGS_PATH,
			data: orders.map((order) =>
				pick(order, ["companyName", "reference", "quantity", "confirmedAt", "newCompany"]),
			),
		},
	];
}

async function findListings(
	ctx: ActionCtx,
	about: string,
	isChannel: boolean,
): Promise<LookupResult[]> {
	const listings = await ctx.runQuery(api.jobListings.queries.getAll, { n: MAX_SEARCHED });
	const matches = listings.filter(({ title, companyName }) =>
		matchesSearch([title, companyName], about),
	);
	return await Promise.all(
		matches.slice(0, MAX_WHOLE).map(async ({ _id: id, companyName }) => {
			const listing = await ctx.runQuery(api.jobListings.queries.getById, { id });
			return {
				title: listing.title,
				path: `${LISTINGS_PATH}/${id}`,
				data: {
					companyName,
					...pick(listing, ["type", "deadline", "published", "teaser", "applicationUrl"]),
					description: formatHtml(listing.description),
					contacts: listing.contacts.map((contact) =>
						pick(contact, isChannel ? ["name", "email"] : ["name", "email", "phone"]),
					),
					totalListings: matches.length > MAX_WHOLE ? matches.length : undefined,
				},
			};
		}),
	);
}

async function findOrders(
	ctx: ActionCtx,
	about: string,
	isChannel: boolean,
): Promise<LookupResult[]> {
	const pending = await ctx.runQuery(api.jobListingOrders.admin.listPending, {});
	const orders = await Promise.all(
		pending
			.filter(({ companyName, reference }) => matchesSearch([companyName, reference], about))
			.slice(0, MAX_WHOLE)
			.map(({ _id: orderId }) => ctx.runQuery(api.jobListingOrders.admin.getOrder, { orderId })),
	);
	return orders
		.filter((order) => order !== null)
		.map(({ company, contact, items, update, ...order }) => ({
			title: `Bestilling ${order.reference} fra ${company?.name ?? "ukjent bedrift"}`,
			path: LISTINGS_PATH,
			data: {
				...pick(order, ["productName", "quantity", "priceOre", "confirmedAt", "note", "feedback"]),
				company: company && {
					...omit(company, ["logoUrl"]),
					description: formatHtml(company.description),
					isNew: order.isNewCompany,
				},
				requestedCompanyChanges:
					update?.status === "pending"
						? {
								name: update.changes.displayName,
								description: update.changes.description && formatHtml(update.changes.description),
								hasNewLogo: Boolean(update.changes.logoUrl),
							}
						: undefined,
				contact: isChannel ? omit(contact, ["phone"]) : contact,
				...(isChannel
					? { notice: CHANNEL_NOTICE }
					: { billing: { ...order.billing, ehfInvoice: order.ehfInvoice } }),
				listings: items.map(({ _id, position, description, ...item }) => ({
					...item,
					description: formatHtml(description),
				})),
			},
		}));
}

export const jobListings: Lookup = defineLookup({
	description:
		"Hent de nyeste stillingsannonsene, med bedrift, type, søknadsfrist og om de er publisert. Du får også bestillingene fra bedrifter som venter på at noen i Navet godkjenner eller avviser dem. Med about får du hele teksten i annonsene og alt bedriften fylte ut i bestillingen. Bruk det før du endrer en annonse eller svarer på en bestilling.",
	rules: ["Er archived true, er annonsen hentet fra Navets arkiv og ikke et utkast."],
	input: z.object({
		about: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.optional()
			.describe("Ord fra tittelen, bedriftens navn eller referansen på bestillingen."),
	}),
	find: async (ctx, { about }, isChannel) => {
		if (!about) return await listAll(ctx);
		const found = await Promise.all([
			findOrders(ctx, about, isChannel),
			findListings(ctx, about, isChannel),
		]);
		return found.flat();
	},
});
