import { describe, expect, it } from "vitest";
import { getRefusalMessage, setup } from "../../test/fixtures";
import { eventProduct } from "../../test/products";
import type { Id } from "../_generated/dataModel";
import {
	findActiveProduct,
	resolveEventProduct,
	resolveJobListingProduct,
	toProductSnapshot,
} from "./sales";

describe("toProductSnapshot", () => {
	it("captures the id, name and price of a product", async () => {
		const { t } = await setup();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		const product = await t.run((ctx) => ctx.db.get(productId));
		if (!product) throw new Error("Missing fixture");
		expect(toProductSnapshot(product)).toEqual({
			productId,
			name: eventProduct.name,
			unitPriceOre: eventProduct.unitPriceOre,
			vatRate: eventProduct.vatRate,
		});
	});
});

describe("resolveEventProduct", () => {
	it("returns nothing when no product id is given", async () => {
		const { t } = await setup();
		const fields = await t.run((ctx) => resolveEventProduct(ctx, undefined));
		expect(fields).toEqual({});
	});

	it("keeps the current snapshot and clears the guessed flag when the product is unchanged", async () => {
		const { t } = await setup();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		const current = {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
			productGuessed: true,
		};
		const fields = await t.run((ctx) => resolveEventProduct(ctx, productId, current));
		expect(fields).toEqual({ product: current.product, productGuessed: undefined });
	});

	it("snapshots a new active event product", async () => {
		const { t } = await setup();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		const fields = await t.run((ctx) => resolveEventProduct(ctx, productId));
		expect(fields).toEqual({
			product: {
				productId,
				name: eventProduct.name,
				unitPriceOre: eventProduct.unitPriceOre,
				vatRate: eventProduct.vatRate,
			},
			productGuessed: undefined,
		});
	});

	it("refuses an inactive product", async () => {
		const { t } = await setup();
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, active: false }),
		);
		await expect(
			getRefusalMessage(t.run((ctx) => resolveEventProduct(ctx, productId))),
		).resolves.toBe("Velg et aktivt produkt for arrangementer.");
	});

	it("refuses a product outside the event categories", async () => {
		const { t } = await setup();
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, category: "job_listing" }),
		);
		await expect(
			getRefusalMessage(t.run((ctx) => resolveEventProduct(ctx, productId))),
		).resolves.toBe("Velg et aktivt produkt for arrangementer.");
	});
});

describe("findActiveProduct", () => {
	it("returns the first active product in a category", async () => {
		const { t } = await setup();
		await t.run((ctx) => ctx.db.insert("products", { ...eventProduct, active: false }));
		const activeId = await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, name: "Aktivt", sortOrder: 1 }),
		);
		const activeProduct = await t.run((ctx) => findActiveProduct(ctx, "event"));
		expect(activeProduct?._id).toBe(activeId);
	});

	it("returns null without an active product in the category", async () => {
		const { t } = await setup();
		await t.run((ctx) => ctx.db.insert("products", { ...eventProduct, active: false }));
		const activeProduct = await t.run((ctx) => findActiveProduct(ctx, "event"));
		expect(activeProduct).toBeNull();
	});
});

describe("resolveJobListingProduct", () => {
	it("snapshots the active job listing product", async () => {
		const { t } = await setup();
		const productId: Id<"products"> = await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, category: "job_listing", name: "Annonse" }),
		);
		const fields = await t.run((ctx) => resolveJobListingProduct(ctx));
		expect(fields).toEqual({
			product: {
				productId,
				name: "Annonse",
				unitPriceOre: eventProduct.unitPriceOre,
				vatRate: eventProduct.vatRate,
			},
		});
	});

	it("returns nothing without an active job listing product", async () => {
		const { t } = await setup();
		const fields = await t.run((ctx) => resolveJobListingProduct(ctx));
		expect(fields).toEqual({});
	});
});
