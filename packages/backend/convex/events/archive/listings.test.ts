import type { ListingArchive } from "@workspace/shared/events/archive";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertApplication,
	insertEvent,
	insertSemester,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const SUBMITTED = Date.parse("2022-09-01T10:00:00Z");
const DEADLINE = Date.parse("2022-10-01T21:59:00Z");
const listingApi = api.events.archive.listings;
const removeApi = api.events.archive.remove;
const LOGO = btoa("logo");
const NEW_COMPANY = {
	name: "Fjordkode",
	registryName: "FJORDKODE AS",
	orgNumber: 923609016,
	logo: LOGO,
};

type ArchiveListing = ListingArchive["listings"][number];

const buildListing = (overrides: Partial<ArchiveListing> = {}): ArchiveListing => ({
	key: "2022-09-01:923609016:0",
	title: "Sommerjobb for utviklere",
	type: "Sommerjobb eller internship",
	company: "Fjordkode",
	publishedAt: SUBMITTED,
	deadline: DEADLINE,
	...overrides,
});

const buildArchive = (overrides: Partial<ListingArchive> = {}): ListingArchive => ({
	companies: [NEW_COMPANY],
	listings: [buildListing()],
	...overrides,
});

const buildEventArchive = () => ({
	companies: [NEW_COMPANY],
	events: [
		{
			key: "2016-09-15:Fjordkode",
			eventStart: Date.parse("2016-09-15T14:15:00Z"),
			title: "Bedriftspresentasjon med Fjordkode",
			company: "Fjordkode",
			answers: [],
		},
	],
	feedback: [],
});

async function setupArchive() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	const admin = asUser(t, user);
	const finishJobs = () => t.finishAllScheduledFunctions(vi.runAllTimers);
	const importListings = (archive: unknown) => admin.action(listingApi.importListings, { archive });
	const removeListings = async () => {
		await admin.mutation(removeApi.removeListings, {});
		await finishJobs();
	};
	const removeEvents = async () => {
		await admin.mutation(removeApi.removeArchive, {});
		await finishJobs();
	};
	const countRows = () =>
		t.run(async (ctx) => {
			const tables = [
				"jobListings",
				"companies",
				"companyLogos",
				"events",
				"jobListingOrders",
				"invoices",
			] as const;
			const counts = await Promise.all(
				tables.map(async (table) => [table, (await ctx.db.query(table).collect()).length]),
			);
			const [files, jobs] = await Promise.all([
				ctx.db.system.query("_storage").collect(),
				ctx.db.system.query("_scheduled_functions").collect(),
			]);
			const pendingJobs = jobs.filter(({ state }) => state.kind === "pending").length;
			return { ...Object.fromEntries(counts), files: files.length, pendingJobs };
		});
	const findListing = () =>
		t.run(async (ctx) => {
			const listing = await ctx.db
				.query("jobListings")
				.withIndex("by_importKey", (q) => q.gt("importKey", ""))
				.first();
			if (!listing) throw new Error("Missing archived listing");
			return listing;
		});
	const insertOwnListing = (company: Id<"companies">) =>
		t.run(async (ctx) => {
			const productId = await ctx.db.insert("products", {
				name: "Stillingsannonse",
				shortDescription: "",
				longDescription: "",
				category: "job_listing",
				unitPriceOre: 500_000,
				vatRate: 25,
				active: true,
				sortOrder: 1,
				volumeTiers: [{ quantity: 1, totalPriceOre: 500_000 }],
			});
			return await ctx.db.insert("jobListings", {
				title: "Deltid i høst",
				type: "Deltid",
				teaser: "Egen",
				description: "Egen",
				applicationUrl: "https://example.test",
				published: true,
				publishedAt: NOW - 30 * DAY_MS,
				deadline: NOW + 30 * DAY_MS,
				company,
				contactIds: [],
				product: { productId, name: "Stillingsannonse", unitPriceOre: 500_000 },
			});
		});
	return {
		t,
		companyId,
		admin,
		importListings,
		removeListings,
		removeEvents,
		countRows,
		findListing,
		insertOwnListing,
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("listing archive access", () => {
	it.each(["editor", "internal", null, "visitor"] as const)("refuses %s", async (role) => {
		const { t, countRows } = await setupArchive();
		const user = await insertUser(t, "other@example.test");
		if (role && role !== "visitor") await grantRole(t, user._id, role);
		const client = role === "visitor" ? t : asUser(t, user);
		const rows = await countRows();
		await expect(
			client.action(listingApi.importListings, { archive: buildArchive() }),
		).rejects.toThrow();
		await expect(client.mutation(removeApi.removeListings, {})).rejects.toThrow();
		await expect(client.query(listingApi.getStatus, {})).rejects.toThrow();
		expect(await countRows()).toEqual(rows);
	});
});

describe("listing archive import", () => {
	it("stores the listing without a price, an order, an invoice or a job to run", async () => {
		const { t, admin, importListings, findListing, countRows } = await setupArchive();
		const rows = await countRows();
		expect(await importListings(buildArchive())).toEqual({ added: 1, kept: 0 });
		const listing = await findListing();
		expect(listing).toMatchObject({
			title: "Sommerjobb for utviklere",
			type: "Sommerjobb eller internship",
			published: false,
			publishedAt: SUBMITTED,
			deadline: DEADLINE,
			applicationUrl: "",
			contactIds: [],
		});
		expect(listing).not.toHaveProperty("product");
		expect(listing).not.toHaveProperty("orderId");
		expect(await t.run((ctx) => ctx.db.get(listing.company))).toMatchObject({
			name: "Fjordkode",
			orgNumber: NEW_COMPANY.orgNumber,
		});
		expect(await countRows()).toEqual({
			...rows,
			jobListings: 1,
			companies: 2,
			companyLogos: 2,
			files: Number(rows.files) + 1,
		});
		expect(await admin.query(listingApi.getStatus, {})).toEqual({ listings: 1, companies: 1 });
	});

	it("adds nothing the second time, also when an admin has deleted the listing", async () => {
		const { admin, importListings, findListing, countRows } = await setupArchive();
		await importListings(buildArchive());
		await admin.mutation(api.jobListings.mutations.remove, { id: (await findListing())._id });
		const rows = await countRows();
		expect(await importListings(buildArchive())).toEqual({ added: 0, kept: 1 });
		expect(await countRows()).toEqual(rows);
	});

	it("accepts a listing from the last hour of July 2025", async () => {
		const { importListings } = await setupArchive();
		const listing = buildListing({
			publishedAt: Date.parse("2025-07-31T21:59:00Z"),
			deadline: Date.parse("2025-08-10T21:59:00Z"),
		});
		expect(await importListings(buildArchive({ listings: [listing] }))).toMatchObject({ added: 1 });
	});

	it("leaves an application from the company as it was", async () => {
		const { t, importListings, removeListings, countRows } = await setupArchive();
		const semesterId = await insertSemester(t);
		const applicationId = await insertApplication(t, semesterId, {
			orgNumber: String(NEW_COMPANY.orgNumber),
		});
		const loadApplication = () => t.run((ctx) => ctx.db.get(applicationId));
		const [application, rows] = [await loadApplication(), await countRows()];
		await importListings(buildArchive());
		expect(await loadApplication()).toEqual(application);
		await removeListings();
		expect(await loadApplication()).toEqual(application);
		expect(await countRows()).toEqual(rows);
	});

	it("stops when the company was removed along the way", async () => {
		const { t, companyId, countRows } = await setupArchive();
		await t.run((ctx) => ctx.db.delete(companyId));
		const listing = { ...buildListing(), company: companyId };
		await expect(
			t.mutation(internal.events.archive.listings.insertListings, { listings: [listing] }),
		).rejects.toThrow("Bedriften ble fjernet");
		expect(await countRows()).toMatchObject({ jobListings: 0 });
	});

	it("uses the registered company with the same name", async () => {
		const { companyId, importListings, findListing } = await setupArchive();
		await importListings(
			buildArchive({ companies: [], listings: [buildListing({ company: "Testbedrift" })] }),
		);
		expect((await findListing()).company).toBe(companyId);
	});

	it.each([
		{ name: "an unknown company", archive: buildArchive({ companies: [] }), message: "Fjordkode" },
		{
			name: "a listing students can still apply to",
			archive: buildArchive({ listings: [buildListing({ deadline: NOW + DAY_MS })] }),
			message: "fristen er ute",
		},
		{
			name: "a deadline before the submission",
			archive: buildArchive({ listings: [buildListing({ deadline: SUBMITTED - DAY_MS })] }),
			message: "Fristen kan ikke være før",
		},
		{
			name: "a listing from autumn 2025",
			archive: buildArchive({
				listings: [
					buildListing({
						publishedAt: Date.parse("2025-07-31T22:00:00Z"),
						deadline: Date.parse("2025-10-01T21:59:00Z"),
					}),
				],
			}),
			message: "før høsten 2025",
		},
		{
			name: "a timestamp in seconds",
			archive: buildArchive({ listings: [buildListing({ publishedAt: SUBMITTED / 1000 })] }),
			message: "første semesteret i Innsikt",
		},
		{
			name: "two companies with one name",
			archive: buildArchive({
				companies: [NEW_COMPANY, { ...NEW_COMPANY, orgNumber: 923609017 }],
			}),
			message: "Hver bedrift kan bare stå én gang",
		},
		{
			name: "two listings with one key",
			archive: buildArchive({
				listings: [buildListing(), buildListing({ title: "Sommerjobb" })],
			}),
			message: "sin egen nøkkel",
		},
		{
			name: "an unknown type",
			archive: { companies: [], listings: [{ ...buildListing(), type: "Verv" }] },
			message: "Invalid option",
		},
		{ name: "the event archive", archive: buildEventArchive(), message: "Invalid input" },
	])("refuses $name and stores nothing", async ({ archive, message }) => {
		const { importListings, countRows } = await setupArchive();
		const rows = await countRows();
		await expect(importListings(archive)).rejects.toThrow(message);
		expect(await countRows()).toEqual(rows);
	});
});

describe("archived listings outside the archive page", () => {
	it("are hidden from students and visitors", async () => {
		const { t, admin, importListings, findListing } = await setupArchive();
		await importListings(buildArchive());
		const { _id: id } = await findListing();
		const student = asUser(t, await insertUser(t, "student@example.test"));
		for (const client of [t, student]) {
			expect(await client.query(api.jobListings.queries.getAll, {})).toEqual([]);
			expect(await client.query(api.jobListings.queries.getAllPublishedAndActive, {})).toEqual([]);
			await expect(client.query(api.jobListings.queries.getById, { id })).rejects.toThrow(
				"Stillingsannonsen ble ikke funnet.",
			);
		}
		expect(await admin.query(api.jobListings.queries.getById, { id })).toMatchObject({
			importKey: buildListing().key,
			contacts: [],
		});
	});

	it("cannot be published or edited", async () => {
		const { admin, importListings, findListing } = await setupArchive();
		await importListings(buildArchive());
		const listing = await findListing();
		const { _id: id, title, type, teaser, description, applicationUrl, company } = listing;
		const message = "kan ikke endres eller publiseres";
		await expect(
			admin.mutation(api.jobListings.mutations.setPublished, { id, published: true }),
		).rejects.toThrow(message);
		await expect(
			admin.mutation(api.jobListings.mutations.update, {
				id,
				title,
				type,
				teaser,
				description,
				applicationUrl,
				company,
				published: true,
				deadline: NOW + DAY_MS,
				contacts: [],
			}),
		).rejects.toThrow(message);
		expect(await findListing()).toEqual(listing);
	});

	it("are in the company's history", async () => {
		const { companyId, admin, importListings } = await setupArchive();
		await importListings(
			buildArchive({ companies: [], listings: [buildListing({ company: "Testbedrift" })] }),
		);
		expect(await admin.query(api.companies.history.getHistory, { companyId })).toContainEqual(
			expect.objectContaining({
				at: SUBMITTED,
				label: "Stillingsannonse: Sommerjobb for utviklere",
				detail: "Fra Navets arkiv",
				dateLabel: "Sendt inn",
			}),
		);
	});

	it("never push the company's own listing out of the history", async () => {
		const { companyId, admin, importListings, insertOwnListing } = await setupArchive();
		await insertOwnListing(companyId);
		const listings = Array.from({ length: 60 }, (_, index) =>
			buildListing({ key: `listing:${index}`, company: "Testbedrift" }),
		);
		await importListings(buildArchive({ companies: [], listings }));
		expect(await admin.query(api.companies.history.getHistory, { companyId })).toContainEqual(
			expect.objectContaining({ label: "Stillingsannonse: Deltid i høst" }),
		);
	});
});

describe("figures with archived listings", () => {
	const loadFigures = async (admin: Awaited<ReturnType<typeof setupArchive>>["admin"]) => {
		const [{ archivedListings, ...revenue }, { companies, ...rest }, sales] = await Promise.all([
			admin.query(api.engagement.insight.revenue, { now: NOW }),
			admin.query(api.engagement.insight.companies, { now: NOW }),
			admin.query(api.products.stats.sales, {}),
		]);
		return { archivedListings, companies, own: { revenue, rest, sales } };
	};

	it("keep today's sales and add the listings to their own semester", async () => {
		const { companyId, admin, importListings, insertOwnListing } = await setupArchive();
		await insertOwnListing(companyId);
		const originalFigures = await loadFigures(admin);
		expect(originalFigures.archivedListings).toEqual([]);
		expect(originalFigures.own.sales).toHaveLength(1);

		await importListings(
			buildArchive({
				listings: [
					buildListing(),
					buildListing({ key: "own:0", company: "Testbedrift", type: "Fulltid" }),
				],
			}),
		);
		const updatedFigures = await loadFigures(admin);
		expect(updatedFigures.own).toEqual(originalFigures.own);
		expect(updatedFigures.archivedListings).toEqual([
			{ code: "H22", listingType: "Sommerjobb eller internship", quantity: 1 },
			{ code: "H22", listingType: "Fulltid", quantity: 1 },
		]);
		const [originalCompany] = originalFigures.companies;
		const updatedCompany = updatedFigures.companies.find(
			(company) => company.companyId === companyId,
		);
		expect(updatedCompany).toEqual({
			...originalCompany,
			sales: [
				...(originalCompany?.sales ?? []),
				{ code: "H22", ore: 0, listings: 1, archivedListings: 1 },
			],
		});
		expect(updatedFigures.companies).toHaveLength(2);
	});

	it("leave out companies that are excluded from revenue, and listings without a semester", async () => {
		const { t, companyId, admin, importListings, findListing } = await setupArchive();
		await t.run((ctx) => ctx.db.patch(companyId, { excludedFromRevenue: true }));
		await importListings(
			buildArchive({ companies: [], listings: [buildListing({ company: "Testbedrift" })] }),
		);
		const excluded = await loadFigures(admin);
		expect(excluded.archivedListings).toEqual([]);
		expect(excluded.companies).toEqual([expect.objectContaining({ sales: [] })]);
		const { _id } = await findListing();
		await t.run((ctx) => ctx.db.patch(_id, { publishedAt: undefined }));
		expect((await loadFigures(admin)).companies).toEqual([]);
	});
});

describe("listing archive removal", () => {
	it("restores every table, and the file can be imported again", async () => {
		const { companyId, importListings, removeListings, countRows, insertOwnListing } =
			await setupArchive();
		await insertOwnListing(companyId);
		const rows = await countRows();
		const archive = buildArchive({
			listings: Array.from({ length: 30 }, (_, index) => buildListing({ key: `listing:${index}` })),
		});
		expect(await importListings(archive)).toEqual({ added: 30, kept: 0 });
		await removeListings();
		expect(await countRows()).toEqual(rows);
		expect(await importListings(archive)).toEqual({ added: 30, kept: 0 });
	});

	it("keeps a company somebody has started to use", async () => {
		const { t, importListings, removeListings, findListing, countRows } = await setupArchive();
		await importListings(buildArchive());
		const { company } = await findListing();
		await insertEvent(t, company, { eventStart: NOW - DAY_MS });
		await removeListings();
		expect(await countRows()).toMatchObject({ jobListings: 0, companies: 2, events: 1 });
		expect((await t.run((ctx) => ctx.db.get(company)))?.importKey).toBeUndefined();
	});

	it.each([
		{ name: "listings", first: "events", left: { jobListings: 0, events: 1, companies: 2 } },
		{ name: "events", first: "listings", left: { jobListings: 1, events: 0, companies: 2 } },
	])("removes only the $name when both archives are in", async ({ name, first, left }) => {
		const { admin, importListings, removeListings, removeEvents, countRows } = await setupArchive();
		const importEvents = () =>
			admin.action(api.events.archive.import.importArchive, { archive: buildEventArchive() });
		if (first === "events") await importEvents();
		await importListings(buildArchive());
		if (first === "listings") await importEvents();
		await (name === "listings" ? removeListings() : removeEvents());
		expect(await countRows()).toMatchObject(left);
		await (name === "listings" ? removeEvents() : removeListings());
		expect(await countRows()).toMatchObject({ jobListings: 0, events: 0, companies: 1 });
	});
});
