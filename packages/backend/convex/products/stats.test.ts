import { describe, expect, it } from "vitest";
import {
	setupAdminAndEditor as fixture,
	insertEvent,
	refusalMessageFrom,
} from "../../test/fixtures";
import { eventProduct } from "../../test/products";
import { api } from "../_generated/api";

const jobListingProduct = {
	name: "Stillingsannonse",
	shortDescription: "",
	longDescription: "",
	category: "job_listing" as const,
	vatRate: 25,
	sortOrder: 0,
	active: true,
	volumeTiers: [
		{ quantity: 1, totalPriceOre: 300_000 },
		{ quantity: 2, totalPriceOre: 550_000 },
	],
};

describe("products stats sales", () => {
	it("refuses callers below admin", async () => {
		const { editor } = await fixture();
		await expect(refusalMessageFrom(editor.query(api.products.stats.sales, {}))).resolves.toContain(
			"Unauthorized",
		);
	});

	it("includes event sales with the snapshotted price", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		const eventStart = new Date("2026-10-01T10:00:00Z").getTime();
		await insertEvent(t, companyId, {
			eventStart,
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
		});

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([
			{
				semester: "høst",
				year: 2026,
				productId,
				productName: eventProduct.name,
				category: "event",
				companyId,
				companyName: "Testbedrift",
				excluded: false,
				quantity: 1,
				revenueOre: eventProduct.unitPriceOre,
				guessed: false,
				soldAt: eventStart,
			},
		]);
	});

	it("marks an event sale with a guessed product", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
			productGuessed: true,
		});

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ guessed: true })]);
	});

	it("preserves event provenance when the sold product is gone", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
		});
		await t.run((ctx) => ctx.db.delete(productId));

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ category: "event" })]);
	});

	it("reports zero revenue for an uneventProduct event snapshot", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, unitPriceOre: undefined }),
		);
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name },
		});

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ revenueOre: 0 })]);
	});

	it("excludes events without a product", async () => {
		const { t, companyId, admin } = await fixture();
		await insertEvent(t, companyId);

		expect(await admin.query(api.products.stats.sales, {})).toEqual([]);
	});

	it("counts a presentation by the main sponsor as zero revenue", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
		});
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ revenueOre: 0 })]);
	});

	it("counts a former sponsor's events outside the sponsor period", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		for (const eventStart of [1_000, 2_000, 3_000]) {
			await insertEvent(t, companyId, {
				eventStart,
				product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
			});
		}
		await t.run((ctx) =>
			ctx.db.patch(companyId, { sponsorPeriods: [{ from: 2_000, until: 3_000 }] }),
		);

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales.map(({ soldAt, revenueOre }) => [soldAt, revenueOre])).toEqual([
			[3_000, eventProduct.unitPriceOre],
			[2_000, 0],
			[1_000, eventProduct.unitPriceOre],
		]);
	});

	it("marks sales from a company excluded from revenue", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
		});
		await t.run((ctx) => ctx.db.patch(companyId, { excludedFromRevenue: true }));

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([
			expect.objectContaining({ excluded: true, revenueOre: eventProduct.unitPriceOre }),
		]);
	});

	it("labels an event with an unknown company", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
		await insertEvent(t, companyId, {
			product: { productId, name: eventProduct.name, unitPriceOre: eventProduct.unitPriceOre },
		});
		await t.run((ctx) => ctx.db.delete(companyId));

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ companyName: "Ukjent bedrift" })]);
	});

	it("groups job listing sales per company and semester with tiered pricing", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) => ctx.db.insert("products", jobListingProduct));
		const deadline = new Date("2027-03-01T00:00:00Z").getTime();
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Sommerjobb 1",
				type: "internship",
				teaser: "",
				description: "",
				applicationUrl: "",
				contactIds: [],
				published: true,
				company: companyId,
				deadline,
				publishedAt: deadline,
				product: { productId, name: jobListingProduct.name },
			}),
		);
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Sommerjobb 2",
				type: "internship",
				teaser: "",
				description: "",
				applicationUrl: "",
				contactIds: [],
				published: true,
				company: companyId,
				deadline: deadline + 1000,
				publishedAt: deadline + 1000,
				product: { productId, name: jobListingProduct.name },
				productGuessed: true,
			}),
		);

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([
			expect.objectContaining({
				productId,
				companyId,
				category: "job_listing",
				quantity: 2,
				revenueOre: 550_000,
				guessed: true,
				soldAt: deadline + 1000,
			}),
		]);
	});

	it("excludes job listings without a product", async () => {
		const { t, companyId, admin } = await fixture();
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Uten produkt",
				type: "internship",
				teaser: "",
				description: "",
				applicationUrl: "",
				contactIds: [],
				published: true,
				company: companyId,
				deadline: Date.now(),
			}),
		);

		expect(await admin.query(api.products.stats.sales, {})).toEqual([]);
	});

	it("prices a job listing product without volume tiers as zero", async () => {
		const { t, companyId, admin } = await fixture();
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", { ...jobListingProduct, volumeTiers: undefined }),
		);
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Sommerjobb",
				type: "internship",
				teaser: "",
				description: "",
				applicationUrl: "",
				contactIds: [],
				published: true,
				company: companyId,
				deadline: Date.now(),
				product: { productId, name: jobListingProduct.name },
			}),
		);

		const sales = await admin.query(api.products.stats.sales, {});
		expect(sales).toEqual([expect.objectContaining({ revenueOre: 0 })]);
	});
});
