import {
	JOB_LISTING_MAX_ACTIVE_MONTHS,
	jobListingLatestDeadline,
	jobListingPublishedAt,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { purge } from "../deletions/database";
import { softDelete } from "../deletions/softDelete";
import { mutation } from "../functions";
import { jobListingProductFields } from "../products/sales";

function resolvePublishedAt(
	existing: Doc<"jobListings"> | null,
	publish: boolean,
	deadline: number,
): number | undefined {
	const publishedAt =
		(existing && jobListingPublishedAt(existing)) ?? (publish ? Date.now() : undefined);
	if (publish && publishedAt !== undefined && deadline > jobListingLatestDeadline(publishedAt)) {
		throw new ConvexError(
			`Fristen kan ikke være mer enn ${JOB_LISTING_MAX_ACTIVE_MONTHS} måneder etter at annonsen ble publisert.`,
		);
	}
	return publishedAt;
}

/**
 * Creates a new job listing and its contact records.
 *
 * @param {string} title - The listing title.
 * @param {string} type - The listing type.
 * @param {string} teaser - The listing teaser text.
 * @param {string} description - The full listing description.
 * @param {string} applicationUrl - The application URL.
 * @param {boolean} published - Whether the listing should be publicly visible.
 * @param {Id<"companies">} company - The company id linked to the listing.
 * @param {number} deadline - The application deadline timestamp.
 * @param {{ name: string, email?: string, phone?: string }[]} contacts - The contacts to attach to the listing.
 *
 * @throws - An error if the mutation is called without an authenticated user.
 * @returns {Id<"jobListings">} - The id of the created job listing.
 */
export const create = mutation({
	args: {
		title: v.string(),
		type: v.string(),
		teaser: v.string(),
		description: v.string(),
		applicationUrl: v.string(),
		published: v.boolean(),
		company: v.id("companies"),
		deadline: v.number(),
		contacts: v.array(
			v.object({
				name: v.string(),
				email: v.optional(v.string()),
				phone: v.optional(v.string()),
			}),
		),
	},
	handler: async (ctx, args) => {
		await requireRole(ctx, internalRoles);

		const publishedAt = resolvePublishedAt(null, args.published, args.deadline);

		const listing = await ctx.db.insert("jobListings", {
			title: args.title,
			type: args.type,
			teaser: args.teaser,
			description: args.description,
			applicationUrl: args.applicationUrl,
			published: args.published,
			company: args.company,
			deadline: args.deadline,
			publishedAt,
			...(await jobListingProductFields(ctx)),
		});

		for (const contact of args.contacts) {
			await ctx.db.insert("jobListingContacts", {
				...contact,
				listingId: listing,
			});
		}

		return listing;
	},
});

/**
 * Updates a job listing and replaces its contact records.
 *
 * @param {Id<"jobListings">} id - The id of the listing to update.
 * @param {string} title - The updated listing title.
 * @param {string} type - The updated listing type.
 * @param {string} teaser - The updated listing teaser text.
 * @param {string} description - The updated full listing description.
 * @param {string} applicationUrl - The updated application URL.
 * @param {boolean} published - Whether the listing should be publicly visible.
 * @param {Id<"companies">} company - The updated company id.
 * @param {number} deadline - The updated application deadline timestamp.
 * @param {{ name: string, email?: string, phone?: string }[]} contacts - The updated contacts for the listing.
 *
 * @throws - An error if the mutation is called without an authenticated user.
 * @returns {Id<"jobListings">} - The id of the updated job listing.
 */
export const update = mutation({
	args: {
		id: v.id("jobListings"),
		title: v.string(),
		type: v.string(),
		teaser: v.string(),
		description: v.string(),
		applicationUrl: v.string(),
		published: v.boolean(),
		company: v.id("companies"),
		deadline: v.number(),
		contacts: v.array(
			v.object({
				name: v.string(),
				email: v.optional(v.string()),
				phone: v.optional(v.string()),
			}),
		),
	},
	handler: async (ctx, args) => {
		await requireRole(ctx, internalRoles);

		const existing = await ctx.db.get(args.id);
		if (!existing) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}

		const publishedAt = resolvePublishedAt(existing, args.published, args.deadline);

		const listing = await ctx.db.patch(args.id, {
			title: args.title,
			type: args.type,
			teaser: args.teaser,
			description: args.description,
			applicationUrl: args.applicationUrl,
			published: args.published,
			company: args.company,
			deadline: args.deadline,
			publishedAt,
		});

		const contacts = await ctx.db
			.query("jobListingContacts")
			.withIndex("by_listingId", (q) => q.eq("listingId", args.id))
			.collect();

		for (const contact of contacts) {
			await purge(ctx, contact._id);
		}

		for (const contact of args.contacts) {
			await ctx.db.insert("jobListingContacts", {
				...contact,
				listingId: args.id,
			});
		}

		return listing;
	},
});

export const setPublished = mutation({
	args: {
		id: v.id("jobListings"),
		published: v.boolean(),
	},
	handler: async (ctx, { id, published }) => {
		await requireRole(ctx, internalRoles);

		const existing = await ctx.db.get(id);
		if (!existing) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}

		const publishedAt = resolvePublishedAt(existing, published, existing.deadline);
		await ctx.db.patch(id, { published, publishedAt });

		return id;
	},
});

/**
 * Soft deletes a job listing and all of its contacts.
 *
 * @param {Id<"jobListings">} id - The id of the listing to delete.
 *
 * @throws - An error if the mutation is called without an authenticated user.
 * @returns {DeletionReceipt} - What the client needs to undo the deletion.
 */
export const remove = mutation({
	args: {
		id: v.id("jobListings"),
	},
	handler: async (ctx, { id }) => {
		const user = await requireRole(ctx, internalRoles);
		const listing = await ctx.db.get(id);
		if (!listing) throw new ConvexError("Stillingsannonsen ble ikke funnet.");

		const contacts = await ctx.db
			.query("jobListingContacts")
			.withIndex("by_listingId", (q) => q.eq("listingId", id))
			.collect();

		return await softDelete(ctx, {
			kind: "jobListing",
			actor: user._id,
			rows: { jobListings: [listing], jobListingContacts: contacts },
		});
	},
});
