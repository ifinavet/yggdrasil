import { describe, expect, it } from "vitest";
import {
	asUser,
	grantRole,
	insertApplication,
	insertSemester,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const ORG_NUMBER = 924773189;

async function applicationSetup(orgNumber?: number) {
	const { t, companyId } = await setup();
	if (orgNumber) await t.run((ctx) => ctx.db.patch(companyId, { orgNumber }));
	const user = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, user._id, "super-admin");
	const applicationId = await insertApplication(t, await insertSemester(t));
	const logo = await t.run(async (ctx) => (await ctx.db.get(companyId))?.logo);
	if (!logo) throw new Error("Missing logo");
	const linkedCompany = () =>
		t.run(async (ctx) => (await ctx.db.get(applicationId))?.companyId ?? null);
	const admin = asUser(t, user);
	const profile = async () =>
		(await admin.query(api.semesterPlanning.applications.queries.get, { applicationId })).companyId;
	const fields = { name: "Bekk", description: "", logo };
	return { t, companyId, admin, fields, linkedCompany, profile };
}

describe("company links", () => {
	it("links waiting applications when the company is created", async () => {
		const { t, admin, companyId, fields, linkedCompany } = await applicationSetup();
		expect(await linkedCompany()).toBeNull();

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });

		const linked = await linkedCompany();
		expect(linked).not.toBeNull();
		expect(linked).not.toBe(companyId);
		const company = await t.run((ctx) => ctx.db.get(linked as Id<"companies">));
		expect(company?.orgNumber).toBe(ORG_NUMBER);
	});

	it("links when a company gets the right organisation number", async () => {
		const { admin, companyId, fields, linkedCompany } = await applicationSetup();
		const update = { ...fields, id: companyId, orgNumber: ORG_NUMBER };
		await admin.mutation(api.companies.mutations.update, update);
		expect(await linkedCompany()).toBe(companyId);
	});

	it("keeps the link when the company changes organisation number", async () => {
		const { admin, companyId, fields, profile } = await applicationSetup(ORG_NUMBER);
		await admin.mutation(api.companies.backfill.linkAll, {});
		await admin.mutation(api.companies.mutations.update, {
			...fields,
			id: companyId,
			orgNumber: 987654321,
		});
		expect(await profile()).toBe(companyId);

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });
		expect(await profile()).toBe(companyId);
	});

	it("moves the link from a deleted company to its replacement", async () => {
		const { admin, companyId, fields, profile } = await applicationSetup(ORG_NUMBER);
		await admin.mutation(api.companies.backfill.linkAll, {});
		await admin.mutation(api.companies.mutations.remove, { id: companyId });
		expect(await profile()).toBeNull();

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });
		const replacement = await profile();
		expect(replacement).not.toBeNull();
		expect(replacement).not.toBe(companyId);
	});

	it("links existing applications once", async () => {
		const { admin, companyId, linkedCompany } = await applicationSetup(ORG_NUMBER);
		expect(await admin.mutation(api.companies.backfill.linkAll, {})).toEqual({ linked: 1 });
		expect(await linkedCompany()).toBe(companyId);
		expect(await admin.mutation(api.companies.backfill.linkAll, {})).toEqual({ linked: 0 });
	});

	it("refuses the job for an admin", async () => {
		const { t } = await applicationSetup(ORG_NUMBER);
		const user = await insertUser(t, "vanlig@ifinavet.no");
		await grantRole(t, user._id, "admin");
		await expect(asUser(t, user).mutation(api.companies.backfill.linkAll, {})).rejects.toThrow();
	});
});
