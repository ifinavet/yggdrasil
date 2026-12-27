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
import type { Doc, Id } from "../_generated/dataModel";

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

describe("moveAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	async function storedFixture(
		rows: Pick<Doc<"jobListingContacts">, "name" | "email" | "phone">[],
	) {
		const world = await fixture();
		const id = await world.create([]);
		await world.t.run(async (ctx) => {
			await ctx.db.patch(id, { contactIds: undefined });
			for (const row of rows) {
				await ctx.db.insert("jobListingContacts", { ...row, listingId: id });
			}
		});
		const move = async () => {
			await world.admin.mutation(api.jobListings.contacts.moveAll, {});
			await world.t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		};
		const stored = () => world.t.run((ctx) => ctx.db.query("jobListingContacts").collect());
		return { ...world, id, move, stored };
	}

	it("links known contacts with the company's details and adds the others", async () => {
		const { create, shown, known, id, move, stored } = await storedFixture([
			{ ...KARI, email: "KARI@example.test ", phone: "49999999" },
			OLA,
			{ name: "Per" },
		]);
		await create([KARI]);
		const per = { name: "Per", email: undefined, phone: undefined };
		expect(await shown(id)).toHaveLength(3);

		await move();

		expect(await shown(id)).toEqual([KARI, OLA, per]);
		expect(await known()).toEqual([KARI, OLA, per]);
		expect(await stored()).toEqual([]);
	});

	it("moves deleted listings, so that they come back with their contacts", async () => {
		const { t, admin, shown, id, move, stored } = await storedFixture([OLA]);
		const { deletionId } = await admin.mutation(mutations.remove, { id });
		await t.run(async (ctx) => {
			const deletion = present(await ctx.db.get(deletionId));
			const [row] = await ctx.db.query("jobListingContacts").collect();
			const contact = present(row);
			await ctx.db.patch(contact._id, { deletedAt: deletion.deletedAt });
			await ctx.db.patch(deletionId, {
				rows: [...deletion.rows, { table: "jobListingContacts", id: contact._id }],
			});
		});

		await move();
		expect(await stored()).toEqual([]);

		await t.mutation(internal.deletions.mutations.restore, { deletionId });
		expect(await shown(id)).toEqual([OLA]);
	});

	it("is only for super-admins", async () => {
		const { t } = await fixture();
		const user = await insertUser(t, "other@example.test");
		await grantRole(t, user._id, "admin");
		const call = asUser(t, user).mutation(api.jobListings.contacts.moveAll, {});
		expect(await refusalMessageFrom(call)).toContain("Unauthorized");
	});
});
