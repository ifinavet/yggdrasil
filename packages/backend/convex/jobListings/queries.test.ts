import { describe, expect, it } from "vitest";
import { DAY_IN_MS, refusalMessageFrom, setup, type TestBackend } from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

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

describe("jobListings.queries.companyHasPublishedAndActive", () => {
	const now = Date.UTC(2026, 10, 30);

	async function insertListing(
		t: TestBackend,
		company: Id<"companies">,
		overrides: { published?: boolean; deadline?: number } = {},
	) {
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Utvikler",
				type: "Fulltid",
				teaser: "",
				description: "",
				applicationUrl: "https://example.com",
				published: true,
				company,
				deadline: now + DAY_IN_MS,
				...overrides,
			}),
		);
	}

	async function insertOtherCompany(t: TestBackend) {
		return t.run(async (ctx) => {
			const image = await ctx.storage.store(new Blob(["logo"]));
			const logo = await ctx.db.insert("companyLogos", { name: "annen", image });
			return ctx.db.insert("companies", {
				orgNumber: 111222333,
				name: "Annen bedrift",
				description: "",
				mainSponsor: false,
				logo,
			});
		});
	}

	it("is true when the company has a published listing before its deadline", async () => {
		const { t, companyId } = await setup();
		await insertListing(t, companyId);

		const result = await t.query(api.jobListings.queries.companyHasPublishedAndActive, {
			company: companyId,
			now,
		});

		expect(result).toBe(true);
	});

	it("is false when the company only has unpublished or expired listings", async () => {
		const { t, companyId } = await setup();
		await insertListing(t, companyId, { published: false });
		await insertListing(t, companyId, { deadline: now - DAY_IN_MS });

		const result = await t.query(api.jobListings.queries.companyHasPublishedAndActive, {
			company: companyId,
			now,
		});

		expect(result).toBe(false);
	});

	it("ignores active listings from other companies", async () => {
		const { t, companyId } = await setup();
		const otherCompany = await insertOtherCompany(t);
		await insertListing(t, otherCompany);

		const result = await t.query(api.jobListings.queries.companyHasPublishedAndActive, {
			company: companyId,
			now,
		});

		expect(result).toBe(false);
	});
});
