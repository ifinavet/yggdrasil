import {
	getLatestListingDeadline,
	getListingPublishTime,
	JOB_LISTING_MAX_ACTIVE_MONTHS,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { softDelete } from "../deletions/softDelete";
import { isArchivedListing } from "../events/archive/helper";
import { type MutationCtx, mutation } from "../functions";
import { resolveJobListingProduct } from "../products/sales";
import { linkContacts, listingContact } from "./contacts";
import { listingFields } from "./schema";

function resolvePublishTime(
	existing: Doc<"jobListings"> | null,
	isPublishing: boolean,
	deadline: number,
): number | undefined {
	const publishedAt =
		(existing && getListingPublishTime(existing)) ?? (isPublishing ? Date.now() : undefined);
	if (
		isPublishing &&
		publishedAt !== undefined &&
		deadline > getLatestListingDeadline(publishedAt)
	) {
		throw new ConvexError(
			`Fristen kan ikke være mer enn ${JOB_LISTING_MAX_ACTIVE_MONTHS} måneder etter at annonsen ble publisert.`,
		);
	}
	return publishedAt;
}

async function requireEditableListing(ctx: MutationCtx, id: Id<"jobListings">) {
	const listing = await ctx.db.get(id);
	if (!listing) throw new ConvexError("Stillingsannonsen ble ikke funnet.");
	if (isArchivedListing(listing))
		throw new ConvexError("Annonser fra Navets arkiv kan ikke endres eller publiseres.");
	return listing;
}

const listingArgs = {
	...listingFields,
	contacts: v.array(listingContact),
};

export const create = mutation({
	args: listingArgs,
	handler: async (ctx, { contacts, ...fields }) => {
		await requireRole(ctx, internalRoles);

		const publishedAt = resolvePublishTime(null, fields.published, fields.deadline);

		return await ctx.db.insert("jobListings", {
			...fields,
			publishedAt,
			contactIds: await linkContacts(ctx, fields.company, contacts),
			...(await resolveJobListingProduct(ctx)),
		});
	},
});

export const update = mutation({
	args: { id: v.id("jobListings"), ...listingArgs },
	handler: async (ctx, { id, contacts, ...fields }) => {
		await requireRole(ctx, internalRoles);

		const existing = await requireEditableListing(ctx, id);

		const publishedAt = resolvePublishTime(existing, fields.published, fields.deadline);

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

		const existing = await requireEditableListing(ctx, id);

		const publishedAt = resolvePublishTime(existing, published, existing.deadline);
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
