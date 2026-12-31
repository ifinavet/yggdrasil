import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	getRefusalMessage,
	grantRole,
	insertUser,
	requireValue,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const NOW = new Date("2027-02-01T12:00:00Z");
const { undo } = api.deletions.mutations;
const { restore } = internal.deletions.mutations;
const listings = api.jobListings;
const companies = api.companies;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

afterEach(() => {
	vi.useRealTimers();
});

async function createUndoWorld() {
	const { t, companyId } = await setup();
	const people = {
		admin: await insertUser(t, "admin@example.test"),
		editor: await insertUser(t, "editor@example.test"),
		student: await insertUser(t, "student@example.test"),
	};
	await grantRole(t, people.admin._id, "admin");
	await grantRole(t, people.editor._id, "internal");
	const admin = asUser(t, people.admin);
	const listingId = (await admin.mutation(listings.mutations.create, {
		title: "Sommerjobb",
		type: "Sommerjobb",
		teaser: "",
		description: "",
		applicationUrl: "",
		published: true,
		deadline: NOW.getTime() + 10 * DAY_IN_MS,
		company: companyId,
		contacts: [
			{ name: "Kari", phone: "40000000" },
			{ name: "Ola", phone: "41111111" },
		],
	})) as Id<"jobListings">;
	return {
		t,
		companyId,
		listingId,
		admin,
		internal: asUser(t, people.editor),
		student: asUser(t, people.student),
	};
}

function findDeletionById(t: TestBackend, deletionId: Id<"deletions">) {
	return t.run((ctx) => ctx.db.get(deletionId));
}

describe("deleting a job listing", () => {
	it("hides the listing everywhere and brings it back with its contacts", async () => {
		const { listingId, companyId, admin, internal, student } = await createUndoWorld();
		const listPublicListings = () =>
			student.query(listings.queries.getAllPublishedAndActive, { company: companyId });
		const originalListing = await internal.query(listings.queries.getById, { id: listingId });
		expect(originalListing.contacts).toHaveLength(2);

		const { deletionId } = await admin.mutation(listings.mutations.remove, { id: listingId });

		expect(await listPublicListings()).toEqual([]);
		expect(await admin.query(listings.queries.getAll, {})).toEqual([]);
		await expect(internal.query(listings.queries.getById, { id: listingId })).rejects.toThrow();
		await expect(
			admin.mutation(listings.mutations.setPublished, { id: listingId, published: false }),
		).rejects.toThrow();
		await expect(admin.mutation(listings.mutations.remove, { id: listingId })).rejects.toThrow();

		await admin.mutation(undo, { deletionId });

		expect(await listPublicListings()).toHaveLength(1);
		expect(await internal.query(listings.queries.getById, { id: listingId })).toEqual(
			originalListing,
		);
	});

	it("records who deleted what, and cancels the job when it is undone", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const { deletionId, undoUntil } = await admin.mutation(listings.mutations.remove, {
			id: listingId,
		});
		const deletion = await findDeletionById(t, deletionId);
		expect(undoUntil).toBe((deletion?.deletedAt ?? 0) + UNDO_WINDOW_MS);
		expect(deletion?.rows.map((row) => row.table)).toEqual(["jobListings"]);

		await admin.mutation(undo, { deletionId });

		const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(
			jobs.filter((job) => job.name.includes("runConsequences")).map((job) => job.state.kind),
		).toEqual(["canceled"]);
	});

	it("puts the job off when it starts before the window has passed", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const { deletionId, undoUntil } = await admin.mutation(listings.mutations.remove, {
			id: listingId,
		});
		vi.setSystemTime(undoUntil - 100);

		await t.mutation(internal.deletions.mutations.runConsequences, { deletionId });

		const { consequencesJob } = requireValue(await findDeletionById(t, deletionId));
		const job = await t.run((ctx) => ctx.db.system.get(requireValue(consequencesJob)));
		expect(job).toMatchObject({ scheduledTime: undoUntil, state: { kind: "pending" } });
		await admin.mutation(undo, { deletionId });
		expect(await admin.query(listings.queries.getAll, {})).toHaveLength(1);
	});

	it("says how long is left to undo, but only to those who may undo it", async () => {
		const { listingId, admin, student } = await createUndoWorld();
		const { deletionId, undoUntil } = await admin.mutation(listings.mutations.remove, {
			id: listingId,
		});
		const { timeLeftToUndo } = api.deletions.mutations;

		vi.setSystemTime(undoUntil - 7000);
		expect(await admin.mutation(timeLeftToUndo, { deletionId })).toBe(7000);
		vi.setSystemTime(undoUntil + 1);
		expect(await admin.mutation(timeLeftToUndo, { deletionId })).toBe(0);
		expect(await getRefusalMessage(student.mutation(timeLeftToUndo, { deletionId }))).toContain(
			"Unauthorized",
		);
	});

	it("lets anyone who may delete listings undo it, but nobody else", async () => {
		const { t, listingId, admin, internal, student } = await createUndoWorld();
		const { deletionId } = await admin.mutation(listings.mutations.remove, { id: listingId });

		expect(await getRefusalMessage(student.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);
		await expect(t.mutation(undo, { deletionId })).rejects.toThrow();
		expect((await findDeletionById(t, deletionId))?.undoneAt).toBeUndefined();
		await internal.mutation(undo, { deletionId });
		expect(await student.query(listings.queries.getAllPublishedAndActive, {})).toHaveLength(1);
	});

	it("does nothing the second time, also after the listing is deleted again", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const first = await admin.mutation(listings.mutations.remove, { id: listingId });
		await admin.mutation(undo, { deletionId: first.deletionId });
		await admin.mutation(undo, { deletionId: first.deletionId });

		await admin.mutation(listings.mutations.remove, { id: listingId });
		await admin.mutation(undo, { deletionId: first.deletionId });
		expect((await t.run((ctx) => ctx.db.get(listingId)))?.deletedAt).toBeDefined();
	});

	it("refuses when the window has passed, but keeps the data restorable", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const { deletionId } = await admin.mutation(listings.mutations.remove, { id: listingId });
		vi.advanceTimersByTime(UNDO_WINDOW_MS + 1000);
		await t.finishInProgressScheduledFunctions();

		expect(await getRefusalMessage(admin.mutation(undo, { deletionId }))).toBe(
			"Det er for sent å angre.",
		);
		expect(await admin.query(listings.queries.getAll, {})).toEqual([]);

		await t.mutation(restore, { deletionId });
		await t.mutation(restore, { deletionId });
		expect(await admin.query(listings.queries.getAll, {})).toHaveLength(1);
	});

	it("refuses when a row has been erased for good in the meantime", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const { deletionId } = await admin.mutation(listings.mutations.remove, { id: listingId });
		await t.run((ctx) => ctx.db.delete(listingId));

		expect(await getRefusalMessage(admin.mutation(undo, { deletionId }))).toBe(
			"Dataene er slettet for godt og kan ikke gjenopprettes.",
		);
	});

	it("refuses an unknown deletion", async () => {
		const { t, listingId, admin } = await createUndoWorld();
		const { deletionId } = await admin.mutation(listings.mutations.remove, { id: listingId });
		await t.run((ctx) => ctx.db.delete(deletionId));

		expect(await getRefusalMessage(admin.mutation(undo, { deletionId }))).toBe(
			"Fant ikke slettingen.",
		);
		await t.mutation(internal.deletions.mutations.runConsequences, { deletionId });
		await t.mutation(restore, { deletionId });
	});

	it("wants the company back before its listing", async () => {
		const { listingId, companyId, admin } = await createUndoWorld();
		const listing = await admin.mutation(listings.mutations.remove, { id: listingId });
		const company = await admin.mutation(companies.mutations.remove, { id: companyId });

		expect(await getRefusalMessage(admin.mutation(undo, { deletionId: listing.deletionId }))).toBe(
			"Bedriften til stillingsannonsen er slettet. Gjenopprett den først.",
		);
		await admin.mutation(undo, { deletionId: company.deletionId });
		await admin.mutation(undo, { deletionId: listing.deletionId });
		expect(await admin.query(listings.queries.getAll, {})).toHaveLength(1);
	});
});

describe("deleting a company", () => {
	it("hides it from lists, search and pickers until it is undone", async () => {
		const { companyId, listingId, admin, internal } = await createUndoWorld();
		await admin.mutation(listings.mutations.remove, { id: listingId });
		const listCompanyViews = async () => [
			await admin.query(companies.queries.getAll, {}),
			await admin.query(companies.queries.getAllWithLogoUrl, {}),
			await admin.query(companies.queries.pickerOptions, {}),
			await admin.query(companies.queries.searchByName, { searchQuery: "Testbedrift" }),
			(
				await admin.query(companies.queries.getAllPaged, {
					paginationOpts: { numItems: 10, cursor: null },
				})
			).page,
		];
		const { deletionId } = await admin.mutation(companies.mutations.remove, { id: companyId });

		expect(await listCompanyViews()).toEqual([[], [], [], [], []]);
		await expect(admin.query(companies.queries.getById, { id: companyId })).rejects.toThrow();
		expect(await getRefusalMessage(internal.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);

		await admin.mutation(undo, { deletionId });
		expect((await listCompanyViews()).map((rows) => rows.length)).toEqual([1, 1, 1, 1, 1]);
	});

	it("does not bring back a main sponsor when another company has taken over", async () => {
		const { t, companyId, admin } = await createUndoWorld();
		await admin.mutation(companies.mutations.updateMainSponsor, { companyId });
		const { deletionId } = await admin.mutation(companies.mutations.remove, { id: companyId });
		expect(await admin.query(companies.queries.getMainSponsor, {})).toBeNull();
		const nextId = await t.run(async (ctx) => {
			const deleted = await ctx.db.get(companyId);
			if (!deleted) throw new Error("Expected the row to be kept.");
			const { _id, _creationTime, deletedAt, ...fields } = deleted;
			return await ctx.db.insert("companies", { ...fields, name: "Ny sponsor", mainSponsor: true });
		});

		expect(await getRefusalMessage(admin.mutation(undo, { deletionId }))).toBe(
			"Ny sponsor er blitt hovedsponsor i mellomtiden, så Testbedrift kan ikke gjenopprettes.",
		);
		await t.run((ctx) => ctx.db.patch(nextId, { mainSponsor: false }));
		await admin.mutation(undo, { deletionId });
		expect((await admin.query(companies.queries.getMainSponsor, {}))?._id).toBe(companyId);
	});
});
