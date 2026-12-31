import { NO_FIXED_PRICE_LABEL, PRODUCT_CATEGORY_LABELS } from "@workspace/shared/products";
import { pick } from "convex-helpers";
import { api, internal } from "../../_generated/api";
import { isArchivedListing } from "../../events/archive/helper";
import { getMidgardOrigin } from "../../lib/origins";
import { defineLookup, type Lookup, noInput } from "./define";

const MAX_LISTINGS = 60;

export const organization: Lookup = defineLookup({
	description:
		"Hent hvor mange interne Navet har nå, medregnet styret, hvem som har hvilket verv i styret, og gruppene med antall interne i hver.",
	input: noInput,
	find: async (ctx) => ({
		title: "Organisasjonen i Bifrost",
		path: "/organization",
		data: await ctx.runQuery(internal.assistant.library.organization, {}),
	}),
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
		"Hent de nyeste stillingsannonsene, med bedrift, type, søknadsfrist og om de er publisert. Er archived true, er annonsen hentet fra Navets arkiv og ikke et utkast.",
	input: noInput,
	find: async (ctx) => ({
		title: "Stillingsannonser",
		path: "/job-listings",
		data: (await ctx.runQuery(api.jobListings.queries.getAll, { n: MAX_LISTINGS })).map(
			(listing) => ({
				...pick(listing, ["title", "companyName", "type", "deadline", "published"]),
				...(isArchivedListing(listing) && { archived: true }),
			}),
		),
	}),
});
