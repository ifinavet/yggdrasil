import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertArticle, setupMember } from "../../../test/assistant";
import {
	getProductId,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertUser,
	setup,
} from "../../../test/fixtures";
import type { ActionCtx } from "../../functions";
import { formatData, type Lookup, type LookupResult } from "./define";
import { eventDetails } from "./events";
import { companies } from "./insight";
import { jobListings } from "./jobListings";
import { pages } from "./pages";

const PHONE = "41234567";
const BILLING_EMAIL = "faktura@testbedrift.no";

type Member = Awaited<ReturnType<typeof setupMember>>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function findRows(lookup: Lookup, { caller }: Member, input: object, isChannel = false) {
	const found = await lookup.find(
		{ runQuery: caller.query } as unknown as ActionCtx,
		input,
		isChannel,
	);
	return [found].flat() as LookupResult[];
}

const readAll = (rows: readonly LookupResult[]) =>
	rows.map(({ title, data }) => `${title}\n${formatData(data)}`).join("\n");

describe("an event in full", () => {
	async function setupEvents() {
		const { t, companyId } = await setup();
		const intern = await setupMember(t, { firstName: "Kari" });
		const eventId = await insertEvent(t, companyId, {
			title: "Vårbedpres",
			teaser: "Bli med på bedpres",
			description: "<p>Vi serverer <strong>pizza</strong>.</p>",
			eventStart: Date.now() + 10 * DAY_MS,
		});
		await insertOrganizer(t, eventId, intern._id);
		return { t, companyId, intern, eventId };
	}

	it("has the texts and the organizers, and no students", async () => {
		const { t, intern, eventId } = await setupEvents();
		const student = await insertUser(t, "ola.student@uio.example", {
			firstName: "Ola",
			lastName: "Prøvestudent",
		});
		await insertRegistration(t, eventId, student._id, "registered");
		const rows = await findRows(eventDetails, intern, { event: "Vårbedpres" });
		expect(rows).toHaveLength(1);
		const text = readAll(rows);
		for (const expected of ["Vi serverer pizza.", "Bli med på bedpres", "Kari", "Testbedrift"])
			expect(text).toContain(expected);
		expect(text).not.toMatch(/Prøvestudent|uio\.example/);
	});

	it("is found by date when several have the same name, and is empty for an unknown one", async () => {
		const { t, companyId, intern } = await setupEvents();
		await insertEvent(t, companyId, {
			title: "Vårbedpres",
			eventStart: Date.now() + 20 * DAY_MS,
		});
		const input = { event: "Vårbedpres" };
		expect(await findRows(eventDetails, intern, input)).toHaveLength(2);
		expect(
			await findRows(eventDetails, intern, { ...input, eventDate: "2027-01-18" }),
		).toHaveLength(1);
		expect(await findRows(eventDetails, intern, { event: "Finnes ikke" })).toEqual([]);
	});
});

describe("a job listing and an order in full", () => {
	async function setupListings() {
		const { t, companyId } = await setup();
		const intern = await setupMember(t);
		const productId = await getProductId(t, "regularEvent");
		await intern.runAction("jobListings.create", {
			title: "Sommerjobb som utvikler",
			company: "Testbedrift",
			type: "sommerjobb",
			deadline: "2027-02-01",
			teaser: "Bli med oss i sommer.",
			description: "Du lager **ekte** ting.",
			applicationUrl: "https://example.test/jobb",
			contactName: "Ada Eksempel",
			contactEmail: "ada@example.test",
			contactPhone: PHONE,
		});
		await t.run(async (ctx) => {
			const orderId = await ctx.db.insert("jobListingOrders", {
				reference: "JOB-2026-07",
				submissionId: "order",
				status: "confirmed",
				companyId,
				productId,
				productName: "Stillingsannonse",
				startup: false,
				quantity: 1,
				priceOre: 500_000,
				contact: { name: "Per Bestiller", email: "per@example.test", phone: PHONE },
				billing: {
					addressId: await ctx.db.insert("billingAddresses", {
						companyId,
						address: "Fakturaveien 1",
						email: BILLING_EMAIL,
					}),
				},
				confirmedAt: Date.now(),
			});
			await ctx.db.insert("jobListingOrderItems", {
				orderId,
				position: 0,
				title: "Utvikler",
				teaser: "Bli med",
				description: "<p>Vi søker en utvikler.</p>",
				applicationUrl: "https://example.test/jobb",
				deadline: "2027-02-01",
				type: "Fulltid",
			});
		});
		return { t, intern };
	}

	it("have the whole text, the contact and the billing address", async () => {
		const { intern } = await setupListings();
		const text = readAll(await findRows(jobListings, intern, { about: "Testbedrift" }));
		for (const expected of [
			"Du lager ekte ting.",
			"Vi søker en utvikler.",
			"Per Bestiller",
			PHONE,
			BILLING_EMAIL,
		])
			expect(text).toContain(expected);
	});

	it("leave out phone numbers and billing in a channel", async () => {
		const { intern } = await setupListings();
		const text = readAll(await findRows(jobListings, intern, { about: "Testbedrift" }, true));
		expect(text).toContain("Vi søker en utvikler.");
		expect(text).toContain("direktemelding");
		expect(text).not.toContain(PHONE);
		expect(text).not.toContain(BILLING_EMAIL);
	});

	it("are only listed by title without a search", async () => {
		const { intern } = await setupListings();
		const text = readAll(await findRows(jobListings, intern, {}));
		expect(text).toContain("Sommerjobb som utvikler");
		expect(text).toContain("JOB-2026-07");
		expect(text).not.toContain("Du lager");
	});
});

describe("pages and drafts", () => {
	async function setupPages() {
		const { t } = await setup();
		const editor = await setupMember(t, { role: "editor" });
		const intern = await setupMember(t);
		await editor.runAction("pages.create", { title: "For bedrifter", text: "Hemmelig utkast." });
		await editor.runAction("pages.create", { title: "Om bedrifter", text: "Åpen tekst." });
		await editor.runAction("pages.setPublished", { article: "Om bedrifter", isPublished: true });
		await insertArticle(t, { title: "Ny rutine", published: false });
		return { editor, intern };
	}

	it("are read by an editor, and marked when they are not published", async () => {
		const { editor } = await setupPages();
		const rows = await findRows(pages, editor, { title: "bedrifter" });
		expect(rows.map(({ title, isRestricted }) => [title, isRestricted])).toEqual(
			expect.arrayContaining([
				["For bedrifter", true],
				["Om bedrifter", false],
			]),
		);
		expect(readAll(rows)).toContain("Hemmelig utkast.");
		expect(readAll(await findRows(pages, editor, {}))).toContain("Ny rutine");
	});

	it("keep drafts out of a channel, also when an editor asks", async () => {
		const { editor } = await setupPages();
		for (const input of [{}, { title: "bedrifter" }, { title: "rutine" }]) {
			const text = readAll(await findRows(pages, editor, input, true));
			expect(text).not.toMatch(/Hemmelig|For bedrifter|Ny rutine/);
		}
		expect(readAll(await findRows(pages, editor, { title: "bedrifter" }, true))).toContain(
			"Åpen tekst.",
		);
	});

	it("link to the website when published, and to the editor before that", async () => {
		const { editor } = await setupPages();
		const paths = Object.fromEntries(
			(await findRows(pages, editor, { title: "bedrifter" })).map(({ title, path }) => [
				title,
				path,
			]),
		);
		expect(paths["Om bedrifter"]).toMatch(/^https?:.*\/info\/om-bedrifter/);
		expect(paths["For bedrifter"]).toMatch(/^\/pages\//);
	});

	it("stay hidden for others until they are published", async () => {
		const { intern } = await setupPages();
		for (const input of [{}, { title: "bedrifter" }, { title: "rutine" }]) {
			const text = readAll(await findRows(pages, intern, input));
			expect(text).not.toMatch(/Hemmelig|For bedrifter|Ny rutine/);
		}
		expect(readAll(await findRows(pages, intern, { title: "bedrifter" }))).toContain("Åpen tekst.");
	});
});

describe("a company in full", () => {
	it("has the number and billing addresses, but not the addresses in a channel", async () => {
		const { t, companyId } = await setup();
		const intern = await setupMember(t);
		await t.run((ctx) =>
			ctx.db.insert("billingAddresses", {
				companyId,
				address: "Fakturaveien 1",
				email: BILLING_EMAIL,
			}),
		);
		const input = { name: "Testbedrift" };
		const text = readAll(await findRows(companies, intern, input));
		expect(text).toContain(BILLING_EMAIL);
		expect(text).toContain("orgNumber");
		expect(readAll(await findRows(companies, intern, input, true))).not.toContain(BILLING_EMAIL);
	});
});
