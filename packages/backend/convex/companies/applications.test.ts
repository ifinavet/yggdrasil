import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertApplication,
	insertSemester,
	insertUser,
	setup,
	uploadLogo,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const ORG_NUMBER = 924773189;

async function createApplicationFixture(orgNumber?: number) {
	const { t, companyId } = await setup();
	if (orgNumber) await t.run((ctx) => ctx.db.patch(companyId, { orgNumber }));
	const user = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, user._id, "super-admin");
	const applicationId = await insertApplication(t, await insertSemester(t));
	const logo = await t.run(async (ctx) => (await ctx.db.get(companyId))?.logo);
	if (!logo) throw new Error("Missing logo");
	const findLinkedCompany = () =>
		t.run(async (ctx) => (await ctx.db.get(applicationId))?.companyId ?? null);
	const admin = asUser(t, user);
	const getApplicationCompanyId = async () =>
		(await admin.query(api.semesterPlanning.applications.queries.get, { applicationId })).companyId;
	const fields = { name: "Bekk", description: "", logo };
	return { t, companyId, applicationId, admin, fields, findLinkedCompany, getApplicationCompanyId };
}

describe("company links", () => {
	it("links waiting applications when the company is created", async () => {
		const { t, admin, companyId, fields, findLinkedCompany } = await createApplicationFixture();
		expect(await findLinkedCompany()).toBeNull();

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });

		const linked = await findLinkedCompany();
		expect(linked).not.toBeNull();
		expect(linked).not.toBe(companyId);
		const company = await t.run((ctx) => ctx.db.get(linked as Id<"companies">));
		expect(company?.orgNumber).toBe(ORG_NUMBER);
	});

	it("drops the profile and logo from the application when the company is created", async () => {
		const { t, admin, applicationId, fields } = await createApplicationFixture();
		const logo = await uploadLogo(t);
		await t.run((ctx) =>
			ctx.db.patch(applicationId, {
				newCompany: { displayName: "Bekk", description: "", logo },
			}),
		);

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });

		const [application, file] = await t.run((ctx) =>
			Promise.all([ctx.db.get(applicationId), ctx.db.system.get("_storage", logo)]),
		);
		expect([application?.newCompany, file]).toEqual([undefined, null]);
	});

	it("refuses a second company with the same organisation number", async () => {
		const { t, admin, fields } = await createApplicationFixture(ORG_NUMBER);
		const refusal = await getRefusalMessage(
			admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER }),
		);
		expect(refusal).toBe("Testbedrift er allerede registrert med samme organisasjonsnummer.");
		expect(await t.run((ctx) => ctx.db.query("companies").collect())).toHaveLength(1);
	});

	it("links when a company gets the right organisation number", async () => {
		const { admin, companyId, fields, findLinkedCompany } = await createApplicationFixture();
		const update = { ...fields, id: companyId, orgNumber: ORG_NUMBER };
		await admin.mutation(api.companies.mutations.update, update);
		expect(await findLinkedCompany()).toBe(companyId);
	});

	it("keeps the link when the company changes organisation number", async () => {
		const { admin, companyId, fields, getApplicationCompanyId } =
			await createApplicationFixture(ORG_NUMBER);
		await admin.mutation(api.companies.mutations.update, {
			...fields,
			id: companyId,
			orgNumber: ORG_NUMBER,
		});
		expect(await getApplicationCompanyId()).toBe(companyId);
		await admin.mutation(api.companies.mutations.update, {
			...fields,
			id: companyId,
			orgNumber: 987654321,
		});
		expect(await getApplicationCompanyId()).toBe(companyId);

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });
		expect(await getApplicationCompanyId()).toBe(companyId);
	});

	it("moves the link from a deleted company to its replacement", async () => {
		const { admin, companyId, fields, getApplicationCompanyId } =
			await createApplicationFixture(ORG_NUMBER);
		await admin.mutation(api.companies.mutations.update, {
			...fields,
			id: companyId,
			orgNumber: ORG_NUMBER,
		});
		expect(await getApplicationCompanyId()).toBe(companyId);
		await admin.mutation(api.companies.mutations.remove, { id: companyId });
		expect(await getApplicationCompanyId()).toBeNull();

		await admin.mutation(api.companies.mutations.create, { ...fields, orgNumber: ORG_NUMBER });
		const replacement = await getApplicationCompanyId();
		expect(replacement).not.toBeNull();
		expect(replacement).not.toBe(companyId);
	});
});
