import type { InsightEvent } from "@workspace/shared/insight";
import { convertOsloDateTime } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import { buildEventFigures } from "./eventFigures";

const NOW = convertOsloDateTime("2026-12-30", "12:00");
const TUESDAY = "2026-10-20";
const THURSDAY = "2026-10-22";

function buildEvent(date: string, overrides: Partial<InsightEvent> = {}): InsightEvent {
	const start = convertOsloDateTime(date, "16:15");
	return {
		id: crypto.randomUUID(),
		start,
		limit: 40,
		registered: 40,
		waitlist: 0,
		pending: 0,
		showedUp: 30,
		fullyRecorded: true,
		turnoutKnown: true,
		isArchived: false,
		product: "Ordinær",
		companyId: "a",
		companyName: "Alfa",
		companyFirstStart: start,
		food: null,
		lead: [],
		gotSeat: [],
		reminder: null,
		late: 0,
		noShows: 10,
		lateUnregistrations: 0,
		filledAt: null,
		opensAt: start,
		offers: [],
		...overrides,
	};
}

const events = [
	buildEvent(THURSDAY, { registered: 10, showedUp: 10 }),
	buildEvent(TUESDAY, { waitlist: 12, pending: 3 }),
	buildEvent(TUESDAY, {
		product: "Stor",
		limit: 100,
		registered: 50,
		companyName: "Beta",
		companyId: "b",
	}),
	buildEvent("2025-02-11", { companyName: "Gamma", companyId: "c", fullyRecorded: false }),
];

describe("buildEventFigures", () => {
	it("sums each group, in weekday order", () => {
		expect(buildEventFigures(events.slice(0, 3), { groupBy: ["weekday"] }, NOW)).toEqual([
			{
				weekday: "Tirsdag",
				events: 2,
				seats: 140,
				wanted: 105,
				wantedShare: expect.stringMatching(/^75\s%$/),
				wantedPerEvent: 52.5,
				unusedSeats: 50,
				queue: 15,
				fullEvents: 1,
				attendance: { rate: expect.stringMatching(/^67\s%$/), events: 2 },
				attendedPerEvent: { average: expect.any(Number), events: 2 },
				hoursToFull: undefined,
			},
			expect.objectContaining({ weekday: "Torsdag", events: 1, unusedSeats: 30, queue: 0 }),
		]);
	});

	it("leaves the unknown figures out for archived events", () => {
		const archived = {
			isArchived: true,
			fullyRecorded: false,
			limit: 0,
			registered: 0,
			showedUp: 40,
		};
		const figures = buildEventFigures(
			[
				buildEvent(TUESDAY, archived),
				buildEvent(TUESDAY, { ...archived, showedUp: 0, turnoutKnown: false }),
			],
			{ groupBy: ["weekday"] },
			NOW,
		);
		expect(JSON.parse(JSON.stringify(figures))).toEqual([
			{
				weekday: "Tirsdag",
				events: 2,
				attendance: "ikke ført",
				attendedPerEvent: { average: 40, events: 1 },
			},
		]);
	});

	it("counts seats only for the events with known seats", () => {
		const figures = buildEventFigures(
			[
				buildEvent(TUESDAY, { limit: 40, registered: 20 }),
				buildEvent(TUESDAY, { isArchived: true, limit: 0, registered: 0 }),
			],
			{ groupBy: ["weekday"] },
			NOW,
		);
		expect(figures).toEqual([
			expect.objectContaining({ events: 2, seats: 40, wantedPerEvent: 20, fullEvents: 0 }),
		]);
	});

	it("crosses two dimensions and leaves out empty groups", () => {
		const rows = buildEventFigures(events, { groupBy: ["product", "weekday"] }, NOW);
		expect(rows).toEqual([
			expect.objectContaining({ product: "Ordinær", weekday: "Tirsdag", events: 2 }),
			expect.objectContaining({ product: "Ordinær", weekday: "Torsdag", events: 1 }),
			expect.objectContaining({ product: "Stor", weekday: "Tirsdag", events: 1 }),
		]);
	});

	it("ranks companies by how many wanted a seat", () => {
		expect(buildEventFigures(events, { groupBy: ["company"] }, NOW)).toEqual([
			expect.objectContaining({ company: "Alfa", wanted: 65 }),
			expect.objectContaining({ company: "Beta", wanted: 50 }),
			expect.objectContaining({ company: "Gamma", wanted: 40, attendance: "ikke ført" }),
		]);
	});

	it.each([
		{
			name: "one value, any case",
			filters: [{ dimension: "semester" as const, values: ["høsten 2026"] }],
			companies: ["Alfa", "Beta"],
		},
		{
			name: "several values",
			filters: [{ dimension: "company" as const, values: ["Beta", "Gamma"] }],
			companies: ["Beta", "Gamma"],
		},
		{
			name: "several dimensions",
			filters: [
				{ dimension: "weekday" as const, values: ["Tirsdag"] },
				{ dimension: "product" as const, values: ["Stor"] },
			],
			companies: ["Beta"],
		},
		{
			name: "values without events",
			filters: [{ dimension: "weekday" as const, values: ["Søndag"] }],
			companies: [],
		},
	])("filters by $name", ({ filters, companies }) => {
		const rows = buildEventFigures(events, { groupBy: ["company"], filters }, NOW);
		expect(rows).toEqual(companies.map((company) => expect.objectContaining({ company })));
	});

	it("gives how many events a share or time rests on", () => {
		const opensAt = convertOsloDateTime("2026-10-06", "12:00");
		const rows = buildEventFigures(
			[
				buildEvent(TUESDAY, { opensAt, filledAt: opensAt + 90 * 60_000 }),
				buildEvent(TUESDAY, { fullyRecorded: false }),
				buildEvent(TUESDAY, { fullyRecorded: false }),
			],
			{ groupBy: ["weekday"] },
			NOW,
		);
		expect(rows).toMatchObject([
			{ events: 3, attendance: { events: 1 }, hoursToFull: { median: 1.5, events: 1 } },
		]);
	});

	it("keeps companies with the same name apart", () => {
		const rows = buildEventFigures(
			["a", "b"].map((companyId) => buildEvent(TUESDAY, { companyId })),
			{ groupBy: ["company"] },
			NOW,
		);
		expect(rows).toMatchObject([
			{ company: "Alfa", events: 1 },
			{ company: "Alfa (2)", events: 1 },
		]);
	});

	it("asks for a filter when there are too many combinations", () => {
		const companyEvents = Array.from({ length: 81 }, (_, index) =>
			buildEvent(TUESDAY, { companyId: `${index}`, companyName: `Bedrift ${index}` }),
		);
		expect(buildEventFigures(companyEvents, { groupBy: ["semester", "company"] }, NOW)).toMatch(
			/81 kombinasjoner.*Avgrens/,
		);
		expect(buildEventFigures(companyEvents, { groupBy: ["company"] }, NOW)).toHaveLength(81);
	});

	it("names the choices when a value is unknown", () => {
		const filters = [{ dimension: "product" as const, values: ["Stor", "Liten"] }];
		expect(buildEventFigures(events, { groupBy: ["weekday"], filters }, NOW)).toBe(
			"Ukjent verdi for product. Velg blant: Ordinær, Stor.",
		);
	});
});
