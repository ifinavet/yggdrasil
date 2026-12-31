import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	endUndoWindow,
	getRefusalMessage,
	grantRole,
	insertEvent,
	insertUser,
	requireValue,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { DELETION_RULES } from "./registry";

const NOW = new Date("2027-02-01T12:00:00Z");
const ORG_NUMBER = 912345678;
const { restoreExpiredDeletion, undo } = api.deletions.mutations;
const { deletedCompanies } = api.deletions.queries;
const { companies, events, jobListings } = api;
const firstPage = { paginationOpts: { numItems: 10, cursor: null } };

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

async function createRestoreWorld() {
	const { t, companyId } = await setup();
	const [adminUser, editorUser] = await Promise.all([
		insertUser(t, "admin@example.test"),
		insertUser(t, "editor@example.test"),
	]);
	await grantRole(t, adminUser._id, "admin");
	await grantRole(t, editorUser._id, "editor");
	await t.run((ctx) => ctx.db.patch(adminUser._id, { firstName: "Kari", lastName: "Hansen" }));
	const logo = await t.run(async (ctx) => (await ctx.db.get(companyId))?.logo);
	if (!logo) throw new Error("Expected the company to have a logo.");
	const admin = asUser(t, adminUser);
	const addCompany = async (name: string, orgNumber: number) => {
		await admin.mutation(companies.mutations.create, { name, orgNumber, description: "", logo });
		const all = await admin.query(companies.queries.getAll, {});
		return requireValue(all.find((company) => company.name === name))._id;
	};
	const removeCompany = async (id: Id<"companies">) =>
		(await admin.mutation(companies.mutations.remove, { id })).deletionId;
	return {
		t,
		admin,
		editor: asUser(t, editorUser),
		addCompany,
		removeCompany,
		solvik: await addCompany("Solvik AS", ORG_NUMBER),
	};
}

type World = Awaited<ReturnType<typeof createRestoreWorld>>;

function publishListing({ admin }: World, company: Id<"companies">, title: string) {
	return admin.mutation(jobListings.mutations.create, {
		title,
		type: "Sommerjobb",
		teaser: "",
		description: "",
		applicationUrl: "",
		published: true,
		deadline: NOW.getTime() + 60 * DAY_IN_MS,
		company,
		contacts: [],
	}) as Promise<Id<"jobListings">>;
}

const listPublicTitles = async (t: TestBackend) =>
	(await t.query(jobListings.queries.getAllPublishedAndActive, {})).map(({ title }) => title);

describe("the list of deleted companies", () => {
	it("shows what was deleted, when and by whom, newest first", async () => {
		const { admin, solvik, addCompany, removeCompany } = await createRestoreWorld();
		const nordlys = await addCompany("Nordlys AS", 987654321);
		vi.setSystemTime(NOW.getTime() + DAY_IN_MS);
		await removeCompany(solvik);
		vi.setSystemTime(NOW.getTime() + 2 * DAY_IN_MS);
		await removeCompany(nordlys);

		const { page } = await admin.query(deletedCompanies, firstPage);

		expect(page).toEqual([
			expect.objectContaining({
				name: "Nordlys AS",
				orgNumber: 987654321,
				deletedAt: NOW.getTime() + 2 * DAY_IN_MS,
				deletedBy: "Kari Hansen",
			}),
			expect.objectContaining({
				name: "Solvik AS",
				orgNumber: ORG_NUMBER,
				deletedAt: NOW.getTime() + DAY_IN_MS,
				deletedBy: "Kari Hansen",
			}),
		]);
	});

	it("comes in pages", async () => {
		const { admin, solvik, addCompany, removeCompany } = await createRestoreWorld();
		const nordlys = await addCompany("Nordlys AS", 987654321);
		await removeCompany(solvik);
		vi.setSystemTime(NOW.getTime() + 1000);
		await removeCompany(nordlys);

		const first = await admin.query(deletedCompanies, {
			paginationOpts: { numItems: 1, cursor: null },
		});
		const second = await admin.query(deletedCompanies, {
			paginationOpts: { numItems: 1, cursor: first.continueCursor },
		});

		expect([...first.page, ...second.page].map(({ name }) => name)).toEqual([
			"Nordlys AS",
			"Solvik AS",
		]);
	});

	it("leaves out other kinds, and companies that were undone or restored", async () => {
		const context = await createRestoreWorld();
		const { t, admin, solvik, addCompany, removeCompany } = context;
		const nordlys = await addCompany("Nordlys AS", 987654321);
		const listingId = await publishListing(context, solvik, "Sommerjobb");
		await admin.mutation(jobListings.mutations.remove, { id: listingId });
		await admin.mutation(undo, { deletionId: await removeCompany(solvik) });
		const deletionId = await removeCompany(nordlys);
		await endUndoWindow(t);
		await admin.mutation(restoreExpiredDeletion, { deletionId });

		expect((await admin.query(deletedCompanies, firstPage)).page).toEqual([]);
	});

	it("still shows a company when the person who deleted it is gone", async () => {
		const { t, admin, solvik, removeCompany } = await createRestoreWorld();
		const deletionId = await removeCompany(solvik);
		const { _id: actor } = await insertUser(t, "gone@example.test");
		await t.run(async (ctx) => {
			await ctx.db.patch(deletionId, { actor });
			await ctx.db.delete(actor);
		});

		const { page } = await admin.query(deletedCompanies, firstPage);
		expect(page.map(({ deletedBy }) => deletedBy)).toEqual(["Ukjent bruker"]);
	});

	it("is only for those who may delete companies", async () => {
		const { t, editor, solvik, removeCompany } = await createRestoreWorld();
		const deletionId = await removeCompany(solvik);
		await endUndoWindow(t);

		for (const caller of [editor, t]) {
			await expect(caller.query(deletedCompanies, firstPage)).rejects.toThrow();
			await expect(caller.mutation(restoreExpiredDeletion, { deletionId })).rejects.toThrow();
		}
		await expect(t.query(companies.queries.getById, { id: solvik })).rejects.toThrow();
	});
});

describe("restoring a company after the undo window", () => {
	it("brings back its page, job listings and events", async () => {
		const context = await createRestoreWorld();
		const { t, admin, solvik, removeCompany } = context;
		const listingId = await publishListing(context, solvik, "Sommerjobb");
		const eventId = await insertEvent(t, solvik, {
			eventStart: NOW.getTime() + 60 * DAY_IN_MS,
			published: true,
		});
		const loadPublicViews = async () => ({
			company: await t.query(companies.queries.getById, { id: solvik }),
			listings: await t.query(jobListings.queries.getAllPublishedAndActive, {}),
			listing: await t.query(jobListings.queries.getById, { id: listingId }),
			event: await t.query(events.queries.getEvent, { identifier: eventId }),
		});
		const originalViews = await loadPublicViews();
		expect(originalViews.listings).toHaveLength(1);
		expect(originalViews.event.hostingCompanyName).toBe("Solvik AS");
		const deletionId = await removeCompany(solvik);
		await endUndoWindow(t);
		vi.setSystemTime(NOW.getTime() + 30 * DAY_IN_MS);
		expect(await getRefusalMessage(admin.mutation(undo, { deletionId }))).toBe(
			"Det er for sent å angre.",
		);

		await admin.mutation(restoreExpiredDeletion, { deletionId });
		await admin.mutation(restoreExpiredDeletion, { deletionId });

		expect(await loadPublicViews()).toEqual(originalViews);
	});

	it("refuses when the organisation number is registered on another company", async () => {
		const { t, admin, solvik, addCompany, removeCompany } = await createRestoreWorld();
		const deletionId = await removeCompany(solvik);
		await endUndoWindow(t);
		const replacement = await addCompany("Solvik Norge AS", ORG_NUMBER);

		expect(await getRefusalMessage(admin.mutation(restoreExpiredDeletion, { deletionId }))).toBe(
			"Solvik Norge AS er allerede registrert med samme organisasjonsnummer.",
		);
		expect((await admin.query(deletedCompanies, firstPage)).page).toHaveLength(1);

		await removeCompany(replacement);
		await admin.mutation(restoreExpiredDeletion, { deletionId });
		expect((await t.query(companies.queries.getById, { id: solvik })).name).toBe("Solvik AS");
	});

	it("lets a deleted duplicate be undone, since that breaks nothing new", async () => {
		const { t, admin, solvik, addCompany, removeCompany } = await createRestoreWorld();
		const kopi = await addCompany("Solvik kopi", 987654321);
		await t.run((ctx) => ctx.db.patch(kopi, { orgNumber: ORG_NUMBER }));

		await admin.mutation(undo, { deletionId: await removeCompany(solvik) });

		expect((await t.query(companies.queries.getById, { id: solvik })).name).toBe("Solvik AS");
	});

	it("refuses when another company has become main sponsor", async () => {
		const { t, admin, solvik, addCompany, removeCompany } = await createRestoreWorld();
		await admin.mutation(companies.mutations.updateMainSponsor, { companyId: solvik });
		const deletionId = await removeCompany(solvik);
		await endUndoWindow(t);
		const nordlys = await addCompany("Nordlys AS", 987654321);
		await admin.mutation(companies.mutations.updateMainSponsor, { companyId: nordlys });

		expect(await getRefusalMessage(admin.mutation(restoreExpiredDeletion, { deletionId }))).toBe(
			"Nordlys AS er blitt hovedsponsor i mellomtiden, så Solvik AS kan ikke gjenopprettes.",
		);
		expect((await t.query(companies.queries.getMainSponsor, {}))?.name).toBe("Nordlys AS");
	});
});

describe("restoring anything else after the undo window", () => {
	it("is only switched on for companies", () => {
		const kinds = Object.entries(DELETION_RULES)
			.filter(([, rules]) => rules.requireRestorableLate)
			.map(([kind]) => kind);
		expect(kinds).toEqual(["company"]);
	});

	it("is refused, and the row stays deleted", async () => {
		const context = await createRestoreWorld();
		const { t, admin, solvik } = context;
		const listingId = await publishListing(context, solvik, "Sommerjobb");
		const { deletionId } = await admin.mutation(jobListings.mutations.remove, { id: listingId });
		await endUndoWindow(t);

		expect(await getRefusalMessage(admin.mutation(restoreExpiredDeletion, { deletionId }))).toBe(
			"Dette kan bare angres de første sekundene etter slettingen.",
		);
		expect(await listPublicTitles(t)).toEqual([]);
	});
});
