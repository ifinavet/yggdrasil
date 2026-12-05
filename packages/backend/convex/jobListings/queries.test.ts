import { describe, expect, it } from "vitest";
import { asUser, grantRole, insertUser, refusalMessageFrom, setup } from "../../test/fixtures";
import { api } from "../_generated/api";

describe("jobListings.queries.getById", () => {
	it("refuses an id that is not a job listing id", async () => {
		const { t, companyId } = await setup();

		const malformed = await refusalMessageFrom(
			t.query(api.jobListings.queries.getById, { id: "x" }),
		);
		const otherTable = await refusalMessageFrom(
			t.query(api.jobListings.queries.getById, { id: companyId }),
		);

		expect(malformed).toContain("ikke funnet");
		expect(otherTable).toContain("ikke funnet");
	});
});

async function insertListingWithProduct() {
	const { t, companyId } = await setup();
	const listingId = await t.run(async (ctx) => {
		const productId = await ctx.db.insert("products", {
			name: "Stillingsannonse",
			shortDescription: "",
			longDescription: "",
			category: "job_listing",
			unitPriceOre: 500_000,
			vatRate: 25,
			sortOrder: 0,
			active: true,
		});
		return ctx.db.insert("jobListings", {
			title: "Sommerjobb",
			type: "Sommerjobb",
			teaser: "",
			description: "",
			applicationUrl: "https://example.test/apply",
			published: true,
			company: companyId,
			deadline: Date.now() + 86_400_000,
			product: { productId, name: "Stillingsannonse", unitPriceOre: 500_000, vatRate: 25 },
			productGuessed: true,
		});
	});
	return { t, listingId };
}

describe("job listing queries withhold the sold product", () => {
	it("returns no product to a visitor from any public query", async () => {
		const { t, listingId } = await insertListingWithProduct();

		const listings = [
			await t.query(api.jobListings.queries.getById, { id: listingId }),
			...(await t.query(api.jobListings.queries.getAll, {})),
			...(await t.query(api.jobListings.queries.getAllPublishedAndActive, {})),
		];

		expect(listings).toHaveLength(3);
		for (const listing of listings) {
			expect(listing).toMatchObject({ _id: listingId, title: "Sommerjobb" });
			expect(listing).not.toHaveProperty("product");
			expect(listing).not.toHaveProperty("productGuessed");
		}
	});

	it("returns no product to a signed-in student", async () => {
		const { t, listingId } = await insertListingWithProduct();
		const student = await insertUser(t, "student@example.com");

		const listing = await asUser(t, student).query(api.jobListings.queries.getById, {
			id: listingId,
		});

		expect(listing).not.toHaveProperty("product");
		expect(listing).not.toHaveProperty("productGuessed");
	});

	it("still returns the product to an internal", async () => {
		const { t, listingId } = await insertListingWithProduct();
		const internal = await insertUser(t, "intern@example.com");
		await grantRole(t, internal._id, "internal");
		const asInternal = asUser(t, internal);

		const byId = await asInternal.query(api.jobListings.queries.getById, { id: listingId });
		const [fromList] = await asInternal.query(api.jobListings.queries.getAll, {});

		expect(byId.product?.unitPriceOre).toBe(500_000);
		expect(fromList.product?.unitPriceOre).toBe(500_000);
	});
});
