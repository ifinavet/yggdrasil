import type { OrderedQuery } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { hasCurrentUserRole, internalRoles } from "../auth/accessRights";
import { type QueryCtx, query } from "../functions";
import { findListingContacts } from "./contacts";

type VisibleListing = Omit<Doc<"jobListings">, "contactIds">;

export const getAll = query({
	args: {
		n: v.optional(v.number()),
		type: v.optional(v.string()),
	},
	handler: async (ctx, { n, type }) => {
		const canViewDrafts = await hasCurrentUserRole(ctx, internalRoles);
		const listingsQuery = canViewDrafts
			? buildListingQuery(ctx, type)
			: buildPublishedListingQuery(ctx, type);

		const listings = n ? await listingsQuery.take(n) : await listingsQuery.collect();
		const visibleListings: VisibleListing[] = canViewDrafts
			? listings
			: listings.map(buildPublicListing);

		return await addCompanyToListings(ctx, visibleListings);
	},
});

function buildListingQuery(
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

function buildPublishedListingQuery(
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

		const listingsWithCompany = await addCompanyToListings(ctx, listings.map(buildPublicListing));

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

function buildPublicListing(listing: Doc<"jobListings">) {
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
	const companyIds = [...new Set(listings.map((listing) => listing.company))];
	const companies = new Map(
		await Promise.all(
			companyIds.map(async (companyId) => [companyId, await loadCompany(ctx, companyId)] as const),
		),
	);
	return listings.flatMap((listing) => {
		const company = companies.get(listing.company);
		return company ? [{ ...listing, ...company }] : [];
	});
}

async function loadCompany(ctx: QueryCtx, companyId: Id<"companies">) {
	const company = await ctx.db.get(companyId);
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
		companyName: company.name || "Ukjent bedrift",
		companyLogo: imageUrl,
		mainSponsor: company.mainSponsor,
	};
}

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

		const canViewInternalFields = await hasCurrentUserRole(ctx, internalRoles);
		const isPublic = listing.published && (await ctx.db.get(listing.company)) !== null;
		if (!isPublic && !canViewInternalFields) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}
		const visibleListing: VisibleListing = canViewInternalFields
			? listing
			: buildPublicListing(listing);

		const contacts = await findListingContacts(ctx, listing);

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
