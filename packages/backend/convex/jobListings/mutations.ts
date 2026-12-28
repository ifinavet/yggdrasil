import {
	JOB_LISTING_MAX_ACTIVE_MONTHS,
	jobListingLatestDeadline,
	jobListingPublishedAt,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { softDelete } from "../deletions/softDelete";
import { mutation } from "../functions";
import { jobListingProductFields } from "../products/sales";
import { linkContacts, listingContact } from "./contacts";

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

const listingArgs = {
	title: v.string(),
	type: v.string(),
	teaser: v.string(),
	description: v.string(),
	applicationUrl: v.string(),
	published: v.boolean(),
	company: v.id("companies"),
	deadline: v.number(),
	contacts: v.array(listingContact),
};

export const create = mutation({
	args: listingArgs,
	handler: async (ctx, { contacts, ...fields }) => {
		await requireRole(ctx, internalRoles);

		const publishedAt = resolvePublishedAt(null, fields.published, fields.deadline);

		return await ctx.db.insert("jobListings", {
			...fields,
			publishedAt,
			contactIds: await linkContacts(ctx, fields.company, contacts),
			...(await jobListingProductFields(ctx)),
		});
	},
});

export const update = mutation({
	args: { id: v.id("jobListings"), ...listingArgs },
	handler: async (ctx, { id, contacts, ...fields }) => {
		await requireRole(ctx, internalRoles);

		const existing = await ctx.db.get(id);
		if (!existing) {
			throw new ConvexError("Stillingsannonsen ble ikke funnet.");
		}

		const publishedAt = resolvePublishedAt(existing, fields.published, fields.deadline);

		return await ctx.db.patch(id, {
			...fields,
			publishedAt,
			contactIds: await linkContacts(ctx, fields.company, contacts),
		});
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

export const remove = mutation({
	args: {
		id: v.id("jobListings"),
	},
	handler: async (ctx, { id }) => {
		const user = await requireRole(ctx, internalRoles);
		const listing = await ctx.db.get(id);
		if (!listing) throw new ConvexError("Stillingsannonsen ble ikke funnet.");

		return await softDelete(ctx, {
			kind: "jobListing",
			actor: user._id,
			rows: { jobListings: [listing] },
		});
	},
});
