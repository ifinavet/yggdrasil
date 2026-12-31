import { isEventProduct } from "@workspace/shared/products";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { MAX_PRODUCTS } from "./helpers";
import type { ProductSnapshot } from "./schema";

type SoldProduct = { product?: ProductSnapshot; productGuessed?: boolean };

export function toProductSnapshot(product: Doc<"products">): ProductSnapshot {
	return {
		productId: product._id,
		name: product.name,
		unitPriceOre: product.unitPriceOre,
		vatRate: product.vatRate,
	};
}

export async function resolveEventProduct(
	ctx: MutationCtx,
	productId: Id<"products"> | undefined,
	current: SoldProduct = {},
): Promise<SoldProduct> {
	if (productId === undefined) return {};
	if (current.product?.productId === productId) {
		return { product: current.product, productGuessed: undefined };
	}

	const product = await ctx.db.get(productId);
	if (!product?.active || !isEventProduct(product)) {
		throw new ConvexError("Velg et aktivt produkt for arrangementer.");
	}
	return { product: toProductSnapshot(product), productGuessed: undefined };
}

export async function findListingProduct(ctx: QueryCtx) {
	const activeProducts = await ctx.db
		.query("products")
		.withIndex("by_active_and_sortOrder", (q) => q.eq("active", true))
		.take(MAX_PRODUCTS);
	return (
		activeProducts.find(
			(product) => product.category === "job_listing" && !!product.volumeTiers?.length,
		) ?? null
	);
}

export async function resolveJobListingProduct(ctx: MutationCtx): Promise<SoldProduct> {
	const product = await findListingProduct(ctx);
	return product ? { product: toProductSnapshot(product) } : {};
}
