import type { ArchivedPrice } from "@workspace/shared/events/archived-prices";
import { convertKronerToOre } from "@workspace/shared/products";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	type EventOverrides,
	getRefusalMessage,
	grantRole,
	insertEvent,
	insertOrganizer,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { eventProduct } from "../../../test/products";
import { api } from "../../_generated/api";
import { refreshEventStats } from "../../engagement/stats";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const PAST = Date.parse("2016-09-15T14:15:00Z");
const EVENT_KEY = "2016-09-15:Fjordkode";
const pricesApi = api.events.archive.prices;

const buildPrice = (overrides: Partial<ArchivedPrice> = {}): ArchivedPrice => ({
	eventKey: EVENT_KEY,
	product: eventProduct.name,
	priceKroner: 17_000,
	...overrides,
});

async function setupPrices() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	const admin = asUser(t, user);
	const productId = await t.run((ctx) => ctx.db.insert("products", eventProduct));
	const insertArchivedEvent = (overrides: EventOverrides = {}) =>
		insertEvent(t, companyId, {
			eventStart: PAST,
			importKey: EVENT_KEY,
			importedTurnout: { attended: 46 },
			...overrides,
		});
	const importPrices = (prices: unknown) =>
		admin.action(pricesApi.importPrices, { archive: { prices } });
	const loadEvents = () => t.run((ctx) => ctx.db.query("events").collect());
	const loadRevenue = () => admin.query(api.engagement.insight.revenue, { now: NOW });
	return {
		t,
		companyId,
		admin,
		productId,
		insertArchivedEvent,
		importPrices,
		loadEvents,
		loadRevenue,
	};
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("price archive access", () => {
	it.each(["editor", "internal", null] as const)("refuses the role %s", async (role) => {
		const { t, insertArchivedEvent, loadEvents } = await setupPrices();
		await insertArchivedEvent();
		const user = await insertUser(t, "other@example.test");
		if (role) await grantRole(t, user._id, role);
		const client = asUser(t, user);
		const events = await loadEvents();
		await expect(
			client.action(pricesApi.importPrices, { archive: { prices: [buildPrice()] } }),
		).rejects.toThrow();
		await expect(client.query(pricesApi.countPricedEvents, {})).rejects.toThrow();
		await expect(client.mutation(pricesApi.removePrices, {})).rejects.toThrow();
		expect(await loadEvents()).toEqual(events);
	});
});

describe("price archive import", () => {
	it("stores the old price on the event, and keeps it on the next import", async () => {
		const { admin, productId, insertArchivedEvent, importPrices, loadEvents } = await setupPrices();
		await insertArchivedEvent();
		const [event] = await loadEvents();
		expect(await importPrices([buildPrice({ guessed: true })])).toEqual({
			priced: 1,
			kept: 0,
			missing: [],
		});
		const pricedEvent = {
			...event,
			product: { productId, name: eventProduct.name, vatRate: 25, unitPriceOre: 1_700_000 },
			productGuessed: true,
		};
		expect(await loadEvents()).toEqual([pricedEvent]);
		expect(await admin.query(pricesApi.countPricedEvents, {})).toBe(1);
		expect(await importPrices([buildPrice({ priceKroner: 5_000 })])).toEqual({
			priced: 0,
			kept: 1,
			missing: [],
		});
		expect(await loadEvents()).toEqual([pricedEvent]);
	});

	it("reports events that are missing, deleted or registered in Bifrost", async () => {
		const { insertArchivedEvent, importPrices, loadEvents } = await setupPrices();
		await insertArchivedEvent({ importKey: "deleted", deletedAt: NOW });
		await insertArchivedEvent({ importKey: "own", importedTurnout: undefined });
		const events = await loadEvents();
		const eventKeys = ["unknown", "deleted", "own"];
		expect(await importPrices(eventKeys.map((eventKey) => buildPrice({ eventKey })))).toEqual({
			priced: 0,
			kept: 0,
			missing: eventKeys,
		});
		expect(await loadEvents()).toEqual(events);
	});

	it("prices more events than one batch holds", async () => {
		const { insertArchivedEvent, importPrices, loadRevenue } = await setupPrices();
		const eventKeys = Array.from({ length: 25 }, (_, index) => `event:${index}`);
		for (const importKey of eventKeys) await insertArchivedEvent({ importKey });
		expect(await importPrices(eventKeys.map((eventKey) => buildPrice({ eventKey })))).toMatchObject(
			{ priced: 25 },
		);
		const { rows } = await loadRevenue();
		expect(rows.reduce((total, { ore }) => total + ore, 0)).toBe(convertKronerToOre(25 * 17_000));
	});

	it.each([
		[
			"a product Bifrost lacks",
			[buildPrice(), buildPrice({ eventKey: "b", product: "Frokost" })],
			"Frokost",
		],
		["a listing product", [buildPrice({ product: "Annonse" })], "Annonse"],
		["a repeated event", [buildPrice(), buildPrice()], "flere ganger"],
		["a negative price", [buildPrice({ priceKroner: -1 })], "ugyldig"],
		["a price with decimals", [buildPrice({ priceKroner: 0.5 })], "ugyldig"],
		["no list", undefined, "liste med priser"],
	])("refuses %s and stores nothing", async (_, prices, message) => {
		const { t, insertArchivedEvent, importPrices, loadEvents } = await setupPrices();
		await insertArchivedEvent();
		await t.run((ctx) =>
			ctx.db.insert("products", { ...eventProduct, name: "Annonse", category: "job_listing" }),
		);
		const events = await loadEvents();
		expect(await getRefusalMessage(importPrices(prices))).toContain(message);
		expect(await loadEvents()).toEqual(events);
	});

	it.each([
		["a list", [], "liste med priser"],
		["a price that is not a row", { prices: ["Fjordkode"] }, "mangler"],
		["a price without an event", { prices: [{ product: "Annonse", priceKroner: 1 }] }, "mangler"],
		["a long event key", { prices: [buildPrice({ eventKey: "a".repeat(201) })] }, "mangler"],
		["a blank product", { prices: [buildPrice({ product: " " })] }, "mangler"],
	])("explains in Norwegian what is wrong with %s", async (_, archive, message) => {
		const { admin } = await setupPrices();
		expect(await getRefusalMessage(admin.action(pricesApi.importPrices, { archive }))).toContain(
			message,
		);
	});

	it.each([
		["retired", { active: false }],
		["external", { category: "external_event" as const }],
	])("accepts the %s product", async (_, fields) => {
		const { t, productId, insertArchivedEvent, importPrices } = await setupPrices();
		await insertArchivedEvent();
		await t.run((ctx) => ctx.db.patch(productId, fields));
		expect(await importPrices([buildPrice()])).toMatchObject({ priced: 1 });
	});
});

describe("price archive revenue", () => {
	it.each([
		["sponsor since an unknown date", { mainSponsor: true }],
		["earlier sponsor", { sponsorPeriods: [{ from: PAST - 1, until: PAST + 1 }] }],
	])("uses the archived price for a company that is %s", async (_, sponsorship) => {
		const { t, companyId, insertArchivedEvent, importPrices, loadRevenue } = await setupPrices();
		await t.run((ctx) => ctx.db.patch(companyId, sponsorship));
		await insertArchivedEvent();
		await insertArchivedEvent({ importKey: "free", eventStart: PAST + 1 });
		await importPrices([buildPrice(), buildPrice({ eventKey: "free", priceKroner: 0 })]);
		const { rows } = await loadRevenue();
		expect(rows.map(({ ore }) => ore)).toEqual([0, 1_700_000]);
	});

	it("adds the old semester without changing sales registered in Bifrost", async () => {
		const { t, companyId, admin, productId, insertArchivedEvent, importPrices, loadRevenue } =
			await setupPrices();
		const registeredId = await insertEvent(t, companyId, {
			eventStart: Date.parse("2026-10-06T14:15:00Z"),
			product: { productId, name: "Egen", unitPriceOre: 3_000_000 },
		});
		const archivedId = await insertArchivedEvent();
		await t.run((ctx) => refreshEventStats(ctx, registeredId));
		await t.run((ctx) => refreshEventStats(ctx, archivedId));
		const loadFigures = async () => {
			const [{ companies }, sales, revenue] = await Promise.all([
				admin.query(api.engagement.insight.companies, { now: NOW }),
				admin.query(api.products.stats.sales, {}),
				loadRevenue(),
			]);
			return { company: companies[0], sales, revenue };
		};
		const registeredFigures = await loadFigures();
		expect(registeredFigures.company?.firstPurchase).toMatchObject({
			code: "H26",
			product: "Egen",
		});
		expect(registeredFigures.revenue.rows).toMatchObject([{ code: "H26", isArchived: false }]);

		await importPrices([buildPrice()]);
		const pricedFigures = await loadFigures();
		expect(pricedFigures.sales).toEqual(registeredFigures.sales);
		expect(pricedFigures.company).toEqual({
			...registeredFigures.company,
			sales: expect.arrayContaining([
				...(registeredFigures.company?.sales ?? []),
				{ code: "H16", ore: 1_700_000, listings: 0 },
			]),
		});
		expect(pricedFigures.revenue).toEqual({
			...registeredFigures.revenue,
			rows: [
				...registeredFigures.revenue.rows,
				{
					soldAt: PAST,
					code: "H16",
					product: eventProduct.name,
					ore: 1_700_000,
					quantity: 1,
					kind: "event",
					listingType: null,
					isArchived: true,
				},
			],
		});
	});
});

describe("price archive removal", () => {
	it("restores the events, and the file can be imported again", async () => {
		const { t, companyId, admin, productId, insertArchivedEvent, importPrices, loadEvents } =
			await setupPrices();
		await insertArchivedEvent();
		const deletedId = await insertArchivedEvent({ importKey: "deleted" });
		await insertEvent(t, companyId, {
			product: { productId, name: "Egen", unitPriceOre: 3_000_000 },
		});
		const events = await loadEvents();
		const prices = [buildPrice({ guessed: true }), buildPrice({ eventKey: "deleted" })];
		await importPrices(prices);
		await t.run((ctx) => ctx.db.patch(deletedId, { deletedAt: NOW }));
		expect(await admin.mutation(pricesApi.removePrices, {})).toBe(2);
		await t.run((ctx) => ctx.db.patch(deletedId, { deletedAt: undefined }));
		expect(await loadEvents()).toEqual(events);
		expect(await importPrices(prices)).toMatchObject({ priced: 2 });
	});

	it("clears the price when the event outlives the archive", async () => {
		const { t, admin, insertArchivedEvent, importPrices, loadEvents } = await setupPrices();
		const eventId = await insertArchivedEvent();
		const organizer = await insertUser(t, "organizer@example.test");
		await insertOrganizer(t, eventId, organizer._id);
		await importPrices([buildPrice({ guessed: true })]);
		await admin.mutation(api.events.archive.remove.removeArchive, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const [event] = await loadEvents();
		expect(event).toMatchObject({ _id: eventId });
		expect(event).not.toHaveProperty("importKey");
		expect(event).not.toHaveProperty("product");
		expect(event).not.toHaveProperty("productGuessed");
	});
});
