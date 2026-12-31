import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	insertMember,
	insertUser,
	requireValue,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";

describe("jobListings.queries.getById", () => {
	it("refuses an id that is not a job listing id", async () => {
		const { t, companyId } = await setup();

		const malformed = await getRefusalMessage(
			t.query(api.jobListings.queries.getById, { id: "x" }),
		);
		const otherTable = await getRefusalMessage(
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
			contactIds: [],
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
		const internal = await insertMember(t, "internal", "intern@example.com");
		const internalClient = asUser(t, internal);

		const listingDetails = await internalClient.query(api.jobListings.queries.getById, {
			id: listingId,
		});
		const [fromList] = await internalClient.query(api.jobListings.queries.getAll, {});

		expect(listingDetails.product?.unitPriceOre).toBe(500_000);
		expect(fromList.product?.unitPriceOre).toBe(500_000);
	});
});

describe("job listings of a deleted company", () => {
	it("are left out of every list and closed to visitors, without breaking the rest", async () => {
		const { t, listingId } = await insertListingWithProduct();
		const user = await insertMember(t, "admin", "admin@example.com");
		const admin = asUser(t, user);
		const otherId = await t.run(async (ctx) => {
			const { _id, _creationTime, ...listing } = requireValue(await ctx.db.get(listingId));
			const company = requireValue(await ctx.db.get(listing.company));
			const otherCompany = await ctx.db.insert("companies", {
				orgNumber: 987654321,
				name: "Nordlys AS",
				description: "",
				mainSponsor: false,
				logo: company.logo,
			});
			await ctx.db.patch(_id, { title: "Slettes" });
			return ctx.db.insert("jobListings", { ...listing, company: otherCompany });
		});
		const { company } = await t.query(api.jobListings.queries.getById, { id: listingId });

		await admin.mutation(api.companies.mutations.remove, { id: company });

		for (const list of [
			await t.query(api.jobListings.queries.getAllPublishedAndActive, {}),
			await t.query(api.jobListings.queries.getAll, {}),
			await admin.query(api.jobListings.queries.getAll, {}),
		]) {
			expect(list.map(({ _id }) => _id)).toEqual([otherId]);
		}
		expect(
			await getRefusalMessage(t.query(api.jobListings.queries.getById, { id: listingId })),
		).toBe("Stillingsannonsen ble ikke funnet.");
		const listing = await admin.query(api.jobListings.queries.getById, { id: listingId });
		expect(listing.title).toBe("Slettes");
	});
});

describe("job listings from a company without a logo", () => {
	it("are listed beside the others", async () => {
		const { t, listingId } = await insertListingWithProduct();
		const orphanListingId = await t.run(async (ctx) => {
			const { _id, _creationTime, ...listing } = requireValue(await ctx.db.get(listingId));
			const {
				_id: _,
				_creationTime: __,
				...company
			} = requireValue(await ctx.db.get(listing.company));
			const image = await ctx.storage.store(new Blob(["gone"]));
			const logo = await ctx.db.insert("companyLogos", { name: "gone", image });
			await ctx.db.delete(logo);
			const companyId = await ctx.db.insert("companies", {
				...company,
				orgNumber: 987654321,
				name: "Uten logo",
				logo,
			});
			return ctx.db.insert("jobListings", { ...listing, company: companyId });
		});

		const listings = await t.query(api.jobListings.queries.getAllPublishedAndActive, {});
		const logoById = new Map(listings.map(({ _id, companyLogo }) => [_id, companyLogo]));

		expect(logoById.get(listingId)).toMatch(/^http/);
		expect(logoById.get(orphanListingId)).toBeNull();
	});
});
