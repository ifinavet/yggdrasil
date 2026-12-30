import { listingArchiveSchema } from "@workspace/shared/events/archive";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { action, internalMutation, query } from "../../functions";
import { parseOrThrow } from "../../lib/validators";
import { countCompanies, countImported } from "./helper";
import { ARCHIVE_TEXT, hasImportKey, splitBatches, storeCompanies } from "./import";

const archivedListing = v.object({
	key: v.string(),
	title: v.string(),
	type: v.string(),
	company: v.id("companies"),
	publishedAt: v.number(),
	deadline: v.number(),
});

export const getStatus = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const [listings, companies] = await Promise.all([
			countImported(ctx, "jobListings"),
			countCompanies(ctx, "listings"),
		]);
		return { listings, companies };
	},
});

export const insertListings = internalMutation({
	args: { listings: v.array(archivedListing) },
	returns: v.number(),
	handler: async (ctx, { listings }) => {
		let added = 0;
		for (const { key, ...listing } of listings) {
			if (await hasImportKey(ctx, "jobListings", key)) continue;
			if (!(await ctx.db.get(listing.company)))
				throw new ConvexError("Bedriften ble fjernet mens annonsene ble hentet.");
			await ctx.db.insert("jobListings", {
				...listing,
				teaser: ARCHIVE_TEXT,
				description: `<p>${ARCHIVE_TEXT}</p>`,
				applicationUrl: "",
				published: false,
				contactIds: [],
				importKey: key,
			});
			added += 1;
		}
		return added;
	},
});

export const importListings = action({
	args: { archive: v.any() },
	returns: v.object({ added: v.number(), kept: v.number() }),
	handler: async (ctx, args) => {
		await ctx.runQuery(internal.events.archive.helper.requireAdmin, {});
		const { companies, listings } = parseOrThrow(
			listingArchiveSchema,
			args.archive,
			"Filen er ugyldig.",
		);
		if (listings.some(({ deadline }) => deadline >= Date.now()))
			throw new ConvexError("Bare annonser der fristen er ute, kan legges i arkivet.");
		const companyIds = await storeCompanies(
			ctx,
			"listings",
			companies,
			new Set(listings.map(({ company }) => company)),
		);
		let added = 0;
		for (const batch of splitBatches(listings))
			added += await ctx.runMutation(internal.events.archive.listings.insertListings, {
				listings: batch.map((listing) => ({
					...listing,
					company: companyIds.get(listing.company) as Id<"companies">,
				})),
			});
		return { added, kept: listings.length - added };
	},
});
