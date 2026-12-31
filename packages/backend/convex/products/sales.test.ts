import { describe, expect, it } from "vitest";
import { getRefusalMessage, setup } from "../../test/fixtures";
import { eventProduct } from "../../test/products";
import { api } from "../_generated/api";
import { resolveEventProduct, resolveJobListingProduct, toProductSnapshot } from "./sales";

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

describe("resolveJobListingProduct", () => {
	const listingProduct = {
		...eventProduct,
		category: "job_listing" as const,
		volumeTiers: [{ quantity: 1, totalPriceOre: 300_000 }],
	};

	it("snapshots the product the order form offers", async () => {
		const { t } = await setup();
		const productId = await t.run(async (ctx) => {
			await ctx.db.insert("products", { ...listingProduct, name: "Bakerst", sortOrder: 4 });
			await ctx.db.insert("products", { ...listingProduct, name: "Arkivert", active: false });
			await ctx.db.insert("products", { ...listingProduct, volumeTiers: [], sortOrder: 1 });
			await ctx.db.insert("products", {
				...listingProduct,
				volumeTiers: undefined,
				sortOrder: 2,
			});
			await ctx.db.insert("products", eventProduct);
			return await ctx.db.insert("products", {
				...listingProduct,
				name: "Annonse",
				sortOrder: 3,
			});
		});

		expect(await t.run((ctx) => resolveJobListingProduct(ctx))).toEqual({
			product: {
				productId,
				name: "Annonse",
				unitPriceOre: eventProduct.unitPriceOre,
				vatRate: eventProduct.vatRate,
			},
		});
		expect(await t.query(api.jobListingOrders.form.product, {})).toMatchObject({ _id: productId });
	});

	it.each([
		["no product", null],
		["only an archived product", { active: false }],
		["only a product without prices", { volumeTiers: undefined }],
		["only an event product", { category: "event" as const }],
	])("returns nothing with %s", async (_, overrides) => {
		const { t } = await setup();
		if (overrides)
			await t.run((ctx) => ctx.db.insert("products", { ...listingProduct, ...overrides }));
		expect(await t.run((ctx) => resolveJobListingProduct(ctx))).toEqual({});
		expect(await t.query(api.jobListingOrders.form.product, {})).toBeNull();
	});
});
