import { describe, expect, it } from "vitest";
import { asUser, DAY_IN_MS, grantRole, insertUser, present, setup } from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { mutations, queries } = api.jobListings;
const KARI = { name: "Kari Eksempel", email: "kari@example.test", phone: "40000000" };
const OLA = { name: "Ola Eksempel", email: undefined, phone: "41111111" };

const buildListing = (company: Id<"companies">) => ({
	title: "Sommerjobb",
	type: "Sommerjobb",
	teaser: "",
	description: "",
	applicationUrl: "",
	published: true,
	deadline: Date.now() + 10 * DAY_IN_MS,
	company,
});

async function createContactsFixture() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "super-admin");
	const admin = asUser(t, user);
	const create = (contacts: { contactId?: string; name: string; phone?: string }[]) =>
		admin.mutation(mutations.create, { ...buildListing(companyId), contacts });
	const loadListingContacts = async (id: Id<"jobListings">) =>
		(await admin.query(queries.getById, { id })).contacts.map(({ id: _id, ...contact }) => contact);
	const loadCompanyContacts = async () =>
		(await admin.query(api.companies.contacts.list, { companyId })).map(
			({ _id, ...contact }) => contact,
		);
	return { t, companyId, admin, create, loadListingContacts, loadCompanyContacts };
}

describe("contacts on a listing", () => {
	it("follow the company's contact", async () => {
		const { companyId, admin, create, loadListingContacts } = await createContactsFixture();
		const id = await create([KARI, OLA]);
		expect(await loadListingContacts(id)).toEqual([KARI, OLA]);

		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		await admin.mutation(api.companies.contacts.save, {
			companyId,
			contactId: present(contact).id as Id<"companyContacts">,
			...KARI,
			phone: "42222222",
		});
		expect(await loadListingContacts(id)).toEqual([{ ...KARI, phone: "42222222" }, OLA]);
	});

	it("keep the company's details when a linked contact is saved with old ones", async () => {
		const { companyId, admin, create, loadListingContacts, loadCompanyContacts } =
			await createContactsFixture();
		const id = await create([KARI]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		await admin.mutation(mutations.update, {
			...buildListing(companyId),
			id,
			contacts: [{ ...KARI, contactId: present(contact).id, phone: "49999999" }],
		});
		expect(await loadListingContacts(id)).toEqual([KARI]);
		expect(await loadCompanyContacts()).toEqual([KARI]);
	});

	it("disappear and come back with the company's contact", async () => {
		const { admin, create, loadListingContacts } = await createContactsFixture();
		const id = await create([KARI, OLA]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		const { deletionId } = await admin.mutation(api.companies.contacts.remove, {
			contactId: present(contact).id as Id<"companyContacts">,
		});
		expect(await loadListingContacts(id)).toEqual([OLA]);
		await admin.mutation(api.deletions.mutations.undo, { deletionId });
		expect(await loadListingContacts(id)).toEqual([KARI, OLA]);
	});

	it("are copied to the new company when the listing moves", async () => {
		const { t, companyId, admin, create, loadListingContacts, loadCompanyContacts } =
			await createContactsFixture();
		const id = await create([KARI]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		const secondCompanyId = await t.run(async (ctx) => {
			const { _id, _creationTime, ...company } = present(await ctx.db.get(companyId));
			return await ctx.db.insert("companies", { ...company, name: "Annen bedrift" });
		});
		await admin.mutation(mutations.update, {
			...buildListing(secondCompanyId),
			id,
			contacts: [{ ...KARI, contactId: present(contact).id }],
		});
		expect(await loadListingContacts(id)).toEqual([KARI]);
		expect(await loadCompanyContacts()).toEqual([KARI]);
		expect(
			await admin.query(api.companies.contacts.list, { companyId: secondCompanyId }),
		).toMatchObject([KARI]);
	});

	it("are listed once each", async () => {
		const { create, loadListingContacts } = await createContactsFixture();
		expect(await loadListingContacts(await create([KARI, KARI]))).toEqual([KARI]);
	});
});
