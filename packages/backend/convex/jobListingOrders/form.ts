import { getLogoProblem } from "@workspace/shared/logo";
import { ConvexError, v } from "convex/values";
import { findCompanyLogoUrl } from "../companies/helper";
import { mutation, type QueryCtx, query } from "../functions";
import { volumeTier } from "../products/schema";
import { orderRateLimiter } from "./rateLimits";

export async function findListingProduct(ctx: QueryCtx) {
	const active = await ctx.db
		.query("products")
		.withIndex("by_active_and_sortOrder", (q) => q.eq("active", true))
		.take(100);
	return (
		active.find((product) => product.category === "job_listing" && !!product.volumeTiers?.length) ??
		null
	);
}

export const companyCard = query({
	args: { companyId: v.id("companies") },
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("companies"),
			name: v.string(),
			orgNumber: v.number(),
			description: v.string(),
			logoUrl: v.union(v.string(), v.null()),
		}),
	),
	handler: async (ctx, { companyId }) => {
		const company = await ctx.db.get(companyId);
		if (!company) return null;
		return {
			_id: company._id,
			name: company.name,
			orgNumber: company.orgNumber,
			description: company.description,
			logoUrl: await findCompanyLogoUrl(ctx, company._id),
		};
	},
});

export const product = query({
	args: {},
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("products"),
			name: v.string(),
			shortDescription: v.string(),
			volumeTiers: v.array(volumeTier),
			startupPriceOre: v.optional(v.number()),
		}),
	),
	handler: async (ctx) => {
		const listingProduct = await findListingProduct(ctx);
		if (!listingProduct) return null;
		return {
			_id: listingProduct._id,
			name: listingProduct.name,
			shortDescription: listingProduct.shortDescription,
			volumeTiers: listingProduct.volumeTiers ?? [],
			startupPriceOre: listingProduct.startupPriceOre,
		};
	},
});

export const uploadedLogoUrl = query({
	args: { logo: v.string() },
	returns: v.union(v.string(), v.null()),
	handler: async (ctx, { logo }) => {
		const storageId = ctx.db.system.normalizeId("_storage", logo);
		const file = storageId && (await ctx.db.system.get("_storage", storageId));
		if (!file || getLogoProblem(file.contentType, file.size)) return null;
		return await ctx.storage.getUrl(file._id);
	},
});

export const generateLogoUploadUrl = mutation({
	args: {},
	returns: v.string(),
	handler: async (ctx) => {
		const limit = await orderRateLimiter.limit(ctx, "jobListingOrderLogoUpload");
		if (!limit.ok) throw new ConvexError("Det er lastet opp mange filer. Prøv igjen senere.");
		return await ctx.storage.generateUploadUrl();
	},
});
