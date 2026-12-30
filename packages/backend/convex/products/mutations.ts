import { ConvexError, v } from "convex/values";
import { adminRoles, requireRole } from "../auth/accessRights";
import { mutation } from "../functions";
import { isCompleteOrdering } from "../lib/ordering";
import {
	diffProduct,
	getNextSortOrder,
	getProductOrThrow,
	MAX_PRODUCTS,
	parseProductInput,
	recordChange,
	requireUniqueName,
} from "./helpers";
import { productFields } from "./schema";
import { seedMissingProducts } from "./seed";

const clearedOptionalFields = {
	unitPriceOre: undefined,
	volumeTiers: undefined,
	startupPriceOre: undefined,
	maxStudents: undefined,
};

export const create = mutation({
	args: productFields,
	handler: async (ctx, args) => {
		const admin = await requireRole(ctx, adminRoles);
		const existing = await ctx.db.query("products").withIndex("by_sortOrder").take(MAX_PRODUCTS);
		if (existing.length >= MAX_PRODUCTS) {
			throw new ConvexError("Maksimalt antall produkter er nådd.");
		}
		const input = parseProductInput(args);
		await requireUniqueName(ctx, input.name);

		const product = { ...input, sortOrder: await getNextSortOrder(ctx), active: true };
		const productId = await ctx.db.insert("products", product);
		await recordChange(ctx, {
			productId,
			changedBy: admin._id,
			action: "created",
			changes: diffProduct({}, product),
		});

		return productId;
	},
});

export const update = mutation({
	args: { id: v.id("products"), ...productFields },
	handler: async (ctx, { id, ...args }) => {
		const admin = await requireRole(ctx, adminRoles);
		const currentProduct = await getProductOrThrow(ctx, id);
		const input = parseProductInput(args);
		await requireUniqueName(ctx, input.name, id);

		const replacement = { ...clearedOptionalFields, ...input };
		await ctx.db.patch(id, replacement);
		await recordChange(ctx, {
			productId: id,
			changedBy: admin._id,
			action: "updated",
			changes: diffProduct(currentProduct, { ...currentProduct, ...replacement }),
		});
	},
});

export const setActive = mutation({
	args: { id: v.id("products"), active: v.boolean() },
	handler: async (ctx, { id, active }) => {
		const admin = await requireRole(ctx, adminRoles);
		const currentProduct = await getProductOrThrow(ctx, id);
		if (currentProduct.active === active) return;

		await ctx.db.patch(id, { active });
		await recordChange(ctx, {
			productId: id,
			changedBy: admin._id,
			action: active ? "restored" : "archived",
			changes: diffProduct(currentProduct, { ...currentProduct, active }),
		});
	},
});

export const reorder = mutation({
	args: { ids: v.array(v.id("products")) },
	handler: async (ctx, { ids }) => {
		const admin = await requireRole(ctx, adminRoles);
		const products = await ctx.db.query("products").withIndex("by_sortOrder").take(MAX_PRODUCTS);
		if (!isCompleteOrdering(ids, products)) {
			throw new ConvexError("Rekkefølgen må inneholde alle produktene nøyaktig én gang.");
		}

		for (const existingProduct of products) {
			const sortOrder = ids.indexOf(existingProduct._id);
			if (existingProduct.sortOrder === sortOrder) continue;
			await ctx.db.patch(existingProduct._id, { sortOrder });
			await recordChange(ctx, {
				productId: existingProduct._id,
				changedBy: admin._id,
				action: "reordered",
				changes: diffProduct(existingProduct, { ...existingProduct, sortOrder }),
			});
		}
	},
});

export const setup = mutation({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		return await seedMissingProducts(ctx);
	},
});
