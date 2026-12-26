import type { OrderedQuery } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { DataModel, Doc } from "../_generated/dataModel";
import { currentUserHasRole, internalRoles } from "../auth/accessRights";
import { type QueryCtx, query } from "../functions";

/**
 * Fetches job listings, optionally filtered by count and type.
 *
 * @param {number | undefined} n - The optional maximum number of listings to return.
 * @param {string | undefined} type - The optional listing type filter.
 *
 * @returns {Promise<Array<Doc<"jobListings"> & { companyName: string, companyLogo: string }>>} - Listings with company metadata.
 */
export const getAll = query({
	args: {
		n: v.optional(v.number()),
		type: v.optional(v.string()),
	},
	handler: async (ctx, { n, type }) => {
		const maySeeUnpublished = await currentUserHasRole(ctx, internalRoles);
		const listingsQuery = maySeeUnpublished
			? allListingsByDeadline(ctx, type)
			: publishedListingsByDeadline(ctx, type);

		const listings = n ? await listingsQuery.take(n) : await listingsQuery.collect();
		const visibleListings: Doc<"jobListings">[] = maySeeUnpublished
			? listings
			: listings.map(publicJobListing);

		return await addCompanyToListings(ctx, visibleListings);
	},
});

function allListingsByDeadline(
	ctx: QueryCtx,
	type: string | undefined,
): OrderedQuery<DataModel["jobListings"]> {
	if (type) {
		return ctx.db
			.query("jobListings")
			.withIndex("by_deadlineAndType", (q) => q.eq("type", type))
			.order("desc");
	}

	return ctx.db.query("jobListings").withIndex("by_deadline").order("desc");
}

function publishedListingsByDeadline(
	ctx: QueryCtx,
	type: string | undefined,
): OrderedQuery<DataModel["jobListings"]> {
	const publishedListings = ctx.db
		.query("jobListings")
		.withIndex("by_deadlineAndPublished", (q) => q.eq("published", true))
		.order("desc");

	if (type) {
		return publishedListings.filter((q) => q.eq(q.field("type"), type));
	}

	return publishedListings;
}

/**
 * Fetches published active job listings with optional filtering and sorting.
 *
 * @param {number | undefined} n - The optional maximum number of listings to return.
 * @param {string | undefined} listingType - The optional listing type filter.
 * @param {string | undefined} sorting - The optional sort mode.
 * @param {Id<"companies"> | undefined} company - The optional company filter.
 *
 * @returns {Promise<Array<PublicJobListing & { companyName: string, companyLogo: string }>>} - Active listings with company metadata.
 */
export const getAllPublishedAndActive = query({
	args: {
		n: v.optional(v.number()),
		listingType: v.optional(v.string()),
		sorting: v.optional(v.string()),
		company: v.optional(v.id("companies")),
	},
	handler: async (ctx, { n, listingType, sorting, company }) => {
		let query: OrderedQuery<DataModel["jobListings"]> = ctx.db
			.query("jobListings")
			.withIndex("by_deadlineAndPublished", (q) =>
				q.eq("published", true).gte("deadline", Date.now()),
			)
			.order("asc");

		if (listingType) {
			query = query.filter((q) => q.eq(q.field("type"), listingType));
		}

		if (company) {
			query = query.filter((q) => q.eq(q.field("company"), company));
		}

		const listings = n ? await query.take(n) : await query.collect();

		const listingsWithCompany = await addCompanyToListings(ctx, listings.map(publicJobListing));

		if (sorting) {
			switch (sorting) {
				case "title":
					return listingsWithCompany.sort((a, b) => a.title.localeCompare(b.title));
				case "deadline_desc":
					return listingsWithCompany.sort((a, b) => b.deadline - a.deadline);
				case "deadline_asc":
					return listingsWithCompany.sort((a, b) => a.deadline - b.deadline);
			}
		}

		return listingsWithCompany.sort((a, b) => Number(b.mainSponsor) - Number(a.mainSponsor));
	},
});

/**
 * Enriches job listings with hosting company name and logo URL. Listings of a deleted company are
 * left out.
 *
 * @param {QueryCtx} ctx - The Convex query context.
 * @param {Doc<"jobListings">[]} listings - The listings to enrich.
 *
 * @throws - An error if the logo or image URL cannot be resolved.
 * @returns {Promise<Array<Doc<"jobListings"> & { companyName: string, companyLogo: string }>>} - The enriched listings.
 */
function publicJobListing(listing: Doc<"jobListings">) {
	const {
		_id,
		_creationTime,
		title,
		type,
		teaser,
		description,
		applicationUrl,
		published,
		company,
		deadline,
		publishedAt,
	} = listing;
	return {
		_id,
		_creationTime,
		title,
		type,
		teaser,
		description,
		applicationUrl,
		published,
		company,
		deadline,
		publishedAt,
	};
}

async function addCompanyToListings<Listing extends Pick<Doc<"jobListings">, "company">>(
	ctx: QueryCtx,
	listings: Listing[],
) {
	const listingsWithCompany = await Promise.all(
		listings.map(async (listing) => {
			const company = await ctx.db.get(listing.company);
			if (!company) return null;

			const logo = await ctx.db.get(company.logo);
			if (!logo) {
				throw new Error(`Company logo with ID ${company.logo} not found`);
			}

			const imageUrl = await ctx.storage.getUrl(logo.image);
			if (!imageUrl) {
				throw new Error(`Image URL for logo with ID ${logo.image} not found`);
			}

			return {
				...listing,
				companyName: company.name || "Ukjent bedrift",
				companyLogo: imageUrl,
				mainSponsor: company.mainSponsor,
			};
		}),
	);

	return listingsWithCompany.filter((listing) => listing !== null);
}

/**
 * Fetches a job listing by id with its contacts.
 *
 * @param {string} id - The id of the listing to fetch, as it appears in the URL.
 *
 * @throws - An error if the id is malformed or the listing cannot be found.
 * @returns {Doc<"jobListings"> & { contacts: Array<{ id: Id<"jobListingContacts">, name: string, email?: string, phone?: string }> }} - The listing with contact data.
 */
export const getById = query({
	args: {
		id: v.string(),
	},
	handler: async (ctx, args) => {
		const id = ctx.db.normalizeId("jobListings", args.id);
		const listing = id ? await ctx.db.get(id) : null;
		if (!id || !listing) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}

		const mayViewInternalFields = await currentUserHasRole(ctx, internalRoles);
		const isPublic = listing.published && (await ctx.db.get(listing.company)) !== null;
		if (!isPublic && !mayViewInternalFields) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}
		const visibleListing: Doc<"jobListings"> = mayViewInternalFields
			? listing
			: publicJobListing(listing);

		const contacts = await ctx.db
			.query("jobListingContacts")
			.withIndex("by_listingId", (q) => q.eq("listingId", id))
			.collect();

		return {
			...visibleListing,
			contacts: contacts.map((contact) => ({
				id: contact._id,
				name: contact.name,
				email: contact.email,
				phone: contact.phone,
			})),
		};
	},
});
