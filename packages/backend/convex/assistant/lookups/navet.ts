import { NO_FIXED_PRICE_LABEL, PRODUCT_CATEGORY_LABELS } from "@workspace/shared/products";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api, internal } from "../../_generated/api";
import { isArchivedListing } from "../../events/archive/helper";
import { getMidgardOrigin } from "../../lib/origins";
import { splitWords } from "../library";
import { defineLookup, type Lookup, noInput } from "./define";

const MAX_LISTINGS = 60;
const LISTINGS_PATH = "/job-listings";

export const organization: Lookup = defineLookup({
	description:
		"Hent hvor mange interne Navet har nå, medregnet styret, hvem som har hvilket verv i styret, og gruppene med antall interne i hver. email er fellesadressen til vervet eller gruppen.",
	input: noInput,
	find: async (ctx) => ({
		title: "Organisasjonen i Bifrost",
		path: "/organization",
		data: await ctx.runQuery(internal.assistant.library.organization, {}),
	}),
});

function matchesWords(text: string, search: string) {
	const words = splitWords(text.normalize("NFC"));
	const parts = splitWords(search.normalize("NFC"));
	return parts.length > 0 && parts.every((part) => words.some((word) => word.startsWith(part)));
}

export const members: Lookup = defineLookup({
	description:
		"Hent e-postadresse, telefonnummer, verv og gruppe for interne i Navet, medregnet styret. Bruk den når brukeren spør om kontaktinfo til en intern, eller når en e-post skal til en intern.",
	input: z.object({
		search: z
			.string()
			.trim()
			.min(1)
			.max(200)
			.describe("Hele eller deler av navnet, vervet eller navnet på gruppen."),
	}),
	find: async (ctx, { search }, isChannel) => {
		const internals = await ctx.runQuery(api.users.organization.queries.getAllInternals, {});
		const found = internals.filter(({ fullName, position, group }) =>
			[fullName, position, group ?? ""].some((text) => matchesWords(text, search)),
		);
		if (found.length === 0) return [];
		return {
			title: "Interne i Navet",
			path: "/organization",
			data: found.map(({ fullName, position, group, email, contact }) => ({
				name: fullName,
				position,
				group,
				email,
				...(!isChannel && { phone: contact.phone }),
			})),
		};
	},
});

export const products: Lookup = defineLookup({
	description: "Hent gjeldende produkter og priser for bedrifter. Alle priser er uten mva.",
	input: noInput,
	find: async (ctx) => ({
		title: "Produkter og priser",
		path: `${getMidgardOrigin()}/companies`,
		data: (await ctx.runQuery(api.products.queries.listActive, {})).map((product) => ({
			...pick(product, [
				"name",
				"shortDescription",
				"unitPriceOre",
				"startupPriceOre",
				"volumeTiers",
				"maxStudents",
			]),
			category: PRODUCT_CATEGORY_LABELS[product.category],
			...(product.unitPriceOre === undefined && { price: NO_FIXED_PRICE_LABEL }),
		})),
	}),
});

export const jobListings: Lookup = defineLookup({
	description:
		"Hent de nyeste stillingsannonsene, med bedrift, type, søknadsfrist og om de er publisert. Er archived true, er annonsen hentet fra Navets arkiv og ikke et utkast. Du får også bestillingene fra bedrifter som venter på at noen i Navet godkjenner eller avviser dem.",
	input: noInput,
	find: async (ctx) => {
		const [listings, orders] = await Promise.all([
			ctx.runQuery(api.jobListings.queries.getAll, { n: MAX_LISTINGS }),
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
		if (orders.length === 0) return foundListings;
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
	},
});
