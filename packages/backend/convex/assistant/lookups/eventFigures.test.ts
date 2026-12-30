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
	buildEvent(TUESDAY, { product: "Stor", limit: 100, registered: 50, companyName: "Beta" }),
	buildEvent("2025-02-11", { companyName: "Gamma", fullyRecorded: false }),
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
				attendance: expect.stringMatching(/^67\s%$/),
				medianHoursToFull: undefined,
			},
			expect.objectContaining({ weekday: "Torsdag", events: 1, unusedSeats: 30, queue: 0 }),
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
			only: [{ dimension: "semester" as const, values: ["høsten 2026"] }],
			companies: ["Alfa", "Beta"],
		},
		{
			name: "several values",
			only: [{ dimension: "company" as const, values: ["Beta", "Gamma"] }],
			companies: ["Beta", "Gamma"],
		},
		{
			name: "several dimensions",
			only: [
				{ dimension: "weekday" as const, values: ["Tirsdag"] },
				{ dimension: "product" as const, values: ["Stor"] },
			],
			companies: ["Beta"],
		},
		{
			name: "values without events",
			only: [{ dimension: "weekday" as const, values: ["Søndag"] }],
			companies: [],
		},
	])("filters by $name", ({ only, companies }) => {
		const rows = buildEventFigures(events, { groupBy: ["company"], only }, NOW);
		expect(rows).toEqual(companies.map((company) => expect.objectContaining({ company })));
	});

	it("names the choices when a value is unknown", () => {
		const only = [{ dimension: "product" as const, values: ["Stor", "Liten"] }];
		expect(buildEventFigures(events, { groupBy: ["weekday"], only }, NOW)).toBe(
			"Ukjent verdi for product. Velg blant: Ordinær, Stor.",
		);
	});
});
