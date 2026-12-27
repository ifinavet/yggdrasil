import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	grantRole,
	insertUser,
	present,
	refusalMessageFrom,
	setup,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { mutations, queries } = api.jobListings;
const KARI = { name: "Kari Eksempel", email: "kari@example.test", phone: "40000000" };
const OLA = { name: "Ola Eksempel", email: undefined, phone: "41111111" };

const listing = (company: Id<"companies">) => ({
	title: "Sommerjobb",
	type: "Sommerjobb",
	teaser: "",
	description: "",
	applicationUrl: "",
	published: true,
	deadline: Date.now() + 10 * DAY_IN_MS,
	company,
});

async function fixture() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "super-admin");
	const admin = asUser(t, user);
	const create = (contacts: { contactId?: string; name: string; phone?: string }[]) =>
		admin.mutation(mutations.create, { ...listing(companyId), contacts });
	const shown = async (id: Id<"jobListings">) =>
		(await admin.query(queries.getById, { id })).contacts.map(({ id: _id, ...contact }) => contact);
	const known = async () =>
		(await admin.query(api.companies.contacts.list, { companyId })).map(
			({ _id, ...contact }) => contact,
		);
	return { t, companyId, admin, create, shown, known };
}

describe("contacts on a listing", () => {
	it("follow the company's contact", async () => {
		const { companyId, admin, create, shown } = await fixture();
		const id = await create([KARI, OLA]);
		expect(await shown(id)).toEqual([KARI, OLA]);

		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		await admin.mutation(api.companies.contacts.save, {
			companyId,
			contactId: present(contact).id as Id<"companyContacts">,
			...KARI,
			phone: "42222222",
		});
		expect(await shown(id)).toEqual([{ ...KARI, phone: "42222222" }, OLA]);
	});

	it("keep the company's details when a linked contact is saved with old ones", async () => {
		const { companyId, admin, create, shown, known } = await fixture();
		const id = await create([KARI]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		await admin.mutation(mutations.update, {
			...listing(companyId),
			id,
			contacts: [{ ...KARI, contactId: present(contact).id, phone: "49999999" }],
		});
		expect(await shown(id)).toEqual([KARI]);
		expect(await known()).toEqual([KARI]);
	});

	it("disappear and come back with the company's contact", async () => {
		const { admin, create, shown } = await fixture();
		const id = await create([KARI, OLA]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		const { deletionId } = await admin.mutation(api.companies.contacts.remove, {
			contactId: present(contact).id as Id<"companyContacts">,
		});
		expect(await shown(id)).toEqual([OLA]);
		await admin.mutation(api.deletions.mutations.undo, { deletionId });
		expect(await shown(id)).toEqual([KARI, OLA]);
	});

	it("are copied to the new company when the listing moves", async () => {
		const { t, companyId, admin, create, shown, known } = await fixture();
		const id = await create([KARI]);
		const [contact] = (await admin.query(queries.getById, { id })).contacts;
		const other = await t.run(async (ctx) => {
			const { _id, _creationTime, ...company } = present(await ctx.db.get(companyId));
			return await ctx.db.insert("companies", { ...company, name: "Annen bedrift" });
		});
		await admin.mutation(mutations.update, {
			...listing(other),
			id,
			contacts: [{ ...KARI, contactId: present(contact).id }],
		});
		expect(await shown(id)).toEqual([KARI]);
		expect(await known()).toEqual([KARI]);
		expect(await admin.query(api.companies.contacts.list, { companyId: other })).toMatchObject([
			KARI,
		]);
	});

	it("are listed once each", async () => {
		const { create, shown } = await fixture();
		expect(await shown(await create([KARI, KARI]))).toEqual([KARI]);
	});
});

describe("dropAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("removes old contact rows from deletions and keeps the rest", async () => {
		const { t, admin, create, shown } = await fixture();
		const id = await create([OLA]);
		const { deletionId } = await admin.mutation(mutations.remove, { id });
		const rows = () => t.run(async (ctx) => present(await ctx.db.get(deletionId)).rows);
		const before = await rows();
		await t.run(async (ctx) => {
			const contactId = await ctx.db.insert("jobListingContacts", { name: "Ola", listingId: id });
			await ctx.db.delete(contactId);
			await ctx.db.patch(deletionId, {
				rows: [...before, { table: "jobListingContacts", id: contactId }],
			});
		});

		await admin.mutation(api.jobListings.contacts.dropAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		expect(await rows()).toEqual(before);

		await t.mutation(internal.deletions.mutations.restore, { deletionId });
		expect(await shown(id)).toEqual([OLA]);
	});

	it("is only for super-admins", async () => {
		const { t } = await fixture();
		const user = await insertUser(t, "other@example.test");
		await grantRole(t, user._id, "admin");
		const call = asUser(t, user).mutation(api.jobListings.contacts.dropAll, {});
		expect(await refusalMessageFrom(call)).toContain("Unauthorized");
	});
});
