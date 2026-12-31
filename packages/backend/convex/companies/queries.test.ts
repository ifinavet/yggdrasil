import { describe, expect, it } from "vitest";
import { asUser, insertMember, setup } from "../../test/fixtures";
import { api } from "../_generated/api";

async function setupWithOrphanedLogo() {
	const { t, companyId } = await setup();
	const orphanId = await t.run(async (ctx) => {
		const image = await ctx.storage.store(new Blob(["gone"]));
		const logo = await ctx.db.insert("companyLogos", { name: "gone", image });
		const id = await ctx.db.insert("companies", {
			orgNumber: 987654321,
			name: "Uten logo",
			description: "",
			mainSponsor: false,
			logo,
		});
		await ctx.db.delete(logo);
		return id;
	});
	return { t, companyId, orphanId };
}

describe("company list queries", () => {
	it("returns each paged company with its logo URL", async () => {
		const { t, companyId } = await setup();

		const result = await t.query(api.companies.queries.getAllPaged, {
			paginationOpts: { numItems: 25, cursor: null },
		});

		expect(result.isDone).toBe(true);
		expect(result.page).toHaveLength(1);
		expect(result.page[0]?._id).toBe(companyId);
		expect(result.page[0]?.logoUrl).toMatch(/^http/);
	});

	it("keeps a paged company whose logo is missing, with a null URL", async () => {
		const { t, companyId, orphanId } = await setupWithOrphanedLogo();

		const { page } = await t.query(api.companies.queries.getAllPaged, {
			paginationOpts: { numItems: 25, cursor: null },
		});
		const urls = new Map(page.map((company) => [company._id, company.logoUrl]));

		expect(urls.get(companyId)).toMatch(/^http/);
		expect(urls.get(orphanId)).toBeNull();
	});

	it("lists the companies to pick from by name, with their organization numbers", async () => {
		const { t, companyId, orphanId } = await setupWithOrphanedLogo();
		const originalCompany = await t.query(api.companies.queries.getById, { id: companyId });

		const options = await t.query(api.companies.queries.pickerOptions, {});

		expect(options).toEqual(
			[
				{ _id: companyId, name: originalCompany.name, orgNumber: originalCompany.orgNumber },
				{ _id: orphanId, name: "Uten logo", orgNumber: 987654321 },
			].sort((a, b) => a.name.localeCompare(b.name, "nb")),
		);
	});

	it("returns every company with its logo URL for searching", async () => {
		const { t, companyId, orphanId } = await setupWithOrphanedLogo();

		const companies = await t.query(api.companies.queries.getAllWithLogoUrl, {});
		const urls = new Map(companies.map((company) => [company._id, company.logoUrl]));

		expect(companies).toHaveLength(2);
		expect(urls.get(companyId)).toMatch(/^http/);
		expect(urls.get(orphanId)).toBeNull();
	});
});

describe("missing logo", () => {
	it.each(["row", "file"] as const)(
		"company and main sponsor without the logo %s",
		async (part) => {
			const { t, orphanId } = await setupWithOrphanedLogo();
			await t.run(async (ctx) => {
				await ctx.db.patch(orphanId, { mainSponsor: true });
				if (part === "row") return;
				const image = await ctx.storage.store(new Blob(["gone"]));
				const logo = await ctx.db.insert("companyLogos", { name: "gone", image });
				await ctx.storage.delete(image);
				await ctx.db.patch(orphanId, { logo });
			});

			const expected = { _id: orphanId, name: "Uten logo", imageUrl: null };
			expect(await t.query(api.companies.queries.getById, { id: orphanId })).toMatchObject(
				expected,
			);
			expect(await t.query(api.companies.queries.getMainSponsor)).toMatchObject(expected);
		},
	);

	it("logo picker", async () => {
		const { t, orphanId } = await setupWithOrphanedLogo();
		const { logo } = await t.query(api.companies.queries.getById, { id: orphanId });
		expect(await t.query(api.companies.queries.getCompanyLogoById, { id: logo })).toBeNull();
	});
});

const INTERNAL_COMPANY_FIELDS = ["excludedFromRevenue", "registryName"] as const;

async function setupWithBilledSponsor() {
	const { t, companyId } = await setup();
	await t.run((ctx) =>
		ctx.db.patch(companyId, {
			mainSponsor: true,
			excludedFromRevenue: true,
			registryName: "TESTBEDRIFT AS",
		}),
	);
	return { t, companyId };
}

describe("company queries withhold revenue fields", () => {
	it("returns no internal field from any query a visitor can call", async () => {
		const { t, companyId } = await setupWithBilledSponsor();

		const paged = await t.query(api.companies.queries.getAllPaged, {
			paginationOpts: { numItems: 25, cursor: null },
		});
		const companies = [
			...paged.page,
			...(await t.query(api.companies.queries.getAll)),
			...(await t.query(api.companies.queries.getAllWithLogoUrl)),
			...(await t.query(api.companies.queries.searchByName, { searchQuery: "Testbedrift" })),
			await t.query(api.companies.queries.getById, { id: companyId }),
			await t.query(api.companies.queries.getMainSponsor),
		];

		expect(companies).toHaveLength(6);
		for (const company of companies) {
			expect(company).toMatchObject({ _id: companyId, name: "Testbedrift" });
			for (const field of INTERNAL_COMPANY_FIELDS) {
				expect(company).not.toHaveProperty(field);
			}
		}
	});

	it("withholds the same fields from a signed-in admin", async () => {
		const { t, companyId } = await setupWithBilledSponsor();
		const admin = await insertMember(t, "admin", "admin@example.test");

		const company = await asUser(t, admin).query(api.companies.queries.getById, { id: companyId });

		for (const field of INTERNAL_COMPANY_FIELDS) {
			expect(company).not.toHaveProperty(field);
		}
	});
});
