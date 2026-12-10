import {
	attendanceByEventBucket,
	attendanceOf,
	capacityOf,
	companyKindOf,
	demandByEventBucket,
	demandOf,
	distinctAndRepeat,
	finalSeatOf,
	foodBuckets,
	gotSeatBars,
	type InsightEvent,
	insightSemesters,
	lastYearValue,
	leadBars,
	offerRange,
	parseSemesterCode,
	productBuckets,
	reminderBars,
	reminderGroupOf,
	repeatNoShows,
	sameDateLastYear,
	semesterCode,
	semesterPoints,
	semesterStartsOf,
	tallyReminder,
	tallySeats,
	weekBucketOf,
} from "@workspace/shared/insight";
import { DAY_MS, eventSemesterRange } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

const at = Date.parse;

function event(overrides: Partial<InsightEvent> = {}): InsightEvent {
	return {
		id: "e",
		start: at("2026-09-10T16:00Z"),
		limit: 10,
		registered: 10,
		waitlist: 0,
		pending: 0,
		showedUp: 8,
		fullyRecorded: true,
		product: "Bedpres",
		companyId: "c1",
		companyName: "Alfa",
		companyFirstStart: at("2025-01-10T00:00Z"),
		food: "Pizza",
		lead: [],
		gotSeat: [],
		reminder: null,
		...overrides,
	};
}

describe("semesters", () => {
	it("starts at våren 2024 and ends with the open semester", () => {
		const codes = insightSemesters(at("2026-12-10T10:00Z")).map(semesterCode);
		expect(codes).toEqual(["V24", "H24", "V25", "H25", "V26", "H26"]);
	});

	it("rejects codes before våren 2024 and malformed codes", () => {
		expect(parseSemesterCode("H23")).toBeNull();
		expect(parseSemesterCode("x")).toBeNull();
		expect(parseSemesterCode(null)).toBeNull();
		expect(parseSemesterCode("H26")).toEqual({ semester: "høst", year: 2026 });
	});

	it("maps the same date one year earlier", () => {
		expect(sameDateLastYear(at("2026-12-10T10:00Z"))).toBe(at("2025-12-10T10:00Z"));
	});
});

describe("attendance", () => {
	it("pools showed up over registered on events with every seat marked", () => {
		const result = attendanceOf([
			event({ registered: 10, showedUp: 9 }),
			event({ registered: 30, showedUp: 21 }),
			event({ registered: 50, showedUp: 0, fullyRecorded: false }),
		]);
		expect(result).toEqual({ rate: 30 / 40, eligible: 2, held: 3, seats: 40 });
	});

	it("has no rate when no event qualifies", () => {
		expect(attendanceOf([event({ fullyRecorded: false })]).rate).toBeNull();
		expect(attendanceOf([]).rate).toBeNull();
	});

	it("groups attendance by week in the semester using the first event as the start", () => {
		const first = at("2026-08-20T16:00Z");
		const events = [
			event({ id: "a", start: first, registered: 10, showedUp: 10 }),
			event({ id: "b", start: first + 8 * DAY_MS, registered: 10, showedUp: 5 }),
			event({ id: "c", start: first + 100 * DAY_MS, registered: 10, showedUp: 0 }),
		];
		const starts = semesterStartsOf(events);
		const rows = attendanceByEventBucket(events, ["1", "2", "3", "4"], (e) =>
			weekBucketOf(e, starts),
		);
		expect(rows.map((row) => [row.label, row.value, row.seats, row.events])).toEqual([
			["1", 0.75, 20, 2],
			["4", 0, 10, 1],
		]);
	});

	it("groups by product and food with an unknown food bucket", () => {
		const events = [
			event({ product: "Kodekveld", food: null }),
			event({ product: "Bedpres", food: "Taco" }),
		];
		expect(productBuckets(events).labels).toEqual(["Bedpres", "Kodekveld"]);
		expect(foodBuckets(events).labels).toEqual(["Taco", "Ukjent mat"]);
	});
});

describe("demand", () => {
	it("divides registered, waitlist and pending offers by seats", () => {
		const result = demandOf([
			event({ limit: 10, registered: 10, waitlist: 4, pending: 1 }),
			event({ limit: 10, registered: 5, waitlist: 0, pending: 0 }),
		]);
		expect(result.demand).toBe(20 / 20);
		expect(result.fill).toBe(15 / 20);
		expect(
			capacityOf([event({ limit: 10, registered: 4, waitlist: 2, pending: 1 })]),
		).toMatchObject({
			unused: 6,
			queue: 3,
		});
	});

	it("never counts a full event as unused seats", () => {
		expect(capacityOf([event({ limit: 5, registered: 7 })]).unused).toBe(0);
	});

	it("separates companies with an earlier semester from first-time companies", () => {
		const spring = eventSemesterRange("høst", 2026).start;
		expect(companyKindOf(event({ companyFirstStart: spring - DAY_MS }))).toBe(0);
		expect(companyKindOf(event({ companyFirstStart: spring + DAY_MS }))).toBe(1);
		const rows = demandByEventBucket(
			[event({ companyFirstStart: spring + DAY_MS })],
			["før", "første"],
			companyKindOf,
		);
		expect(rows.map((row) => row.label)).toEqual(["første"]);
	});
});

describe("same-date comparison", () => {
	it("only counts last year's events up to the same date", () => {
		const events = [
			event({ id: "early", start: at("2025-10-01T16:00Z"), registered: 10, limit: 10 }),
			event({ id: "late", start: at("2025-12-15T16:00Z"), registered: 0, limit: 10 }),
		];
		const marker = lastYearValue(events, at("2026-12-10T10:00Z"), demandOf);
		expect(marker?.value.events).toBe(1);
		expect(marker?.value.demand).toBe(1);
	});

	it("builds one point per semester and flags the open one", () => {
		const semesters = insightSemesters(at("2026-12-10T10:00Z"));
		const points = semesterPoints([event()], semesters, (own) => own.length);
		expect(points.at(-1)).toMatchObject({ open: true, value: 1 });
		expect(points[0]).toMatchObject({ open: false, value: 0 });
	});
});

describe("seat facts", () => {
	const start = at("2026-09-20T16:00Z");

	it("reconstructs the final uninterrupted seat from the log", () => {
		expect(
			finalSeatOf([
				{ at: 1, change: "registered", logged: true },
				{ at: 2, change: "unregistered", logged: true },
				{ at: 5, change: "waitlisted", logged: true },
				{ at: 9, change: "offered", logged: true },
				{ at: 10, change: "accepted", logged: true },
			]),
		).toEqual({ at: 10, viaWaitlist: true });
		expect(
			finalSeatOf([
				{ at: 1, change: "registered", logged: true },
				{ at: 2, change: "unregistered", logged: true },
			]),
		).toBeNull();
		expect(finalSeatOf([{ at: 1, change: "registered", logged: false }])).toBeNull();
	});

	it("buckets lead time and how the seat was obtained", () => {
		const { lead, gotSeat } = tallySeats(start, [
			{ attended: true, seat: { at: start - DAY_MS, viaWaitlist: false } },
			{ attended: false, seat: { at: start - 3 * DAY_MS, viaWaitlist: true } },
			{ attended: true, seat: { at: start - 8 * DAY_MS, viaWaitlist: false } },
			{ attended: true, seat: { at: start - 20 * DAY_MS, viaWaitlist: false } },
			{ attended: true, seat: { at: start - DAY_MS, viaWaitlist: true } },
			{ attended: false, seat: null },
		]);
		expect(lead).toEqual([2, 2, 1, 0, 1, 1, 1, 1, 1, 0]);
		expect(gotSeat).toEqual([3, 3, 1, 0, 1, 1]);
	});

	it("turns facts into bars and hides empty buckets", () => {
		const { lead, gotSeat } = tallySeats(start, [
			{ attended: true, seat: { at: start - DAY_MS, viaWaitlist: false } },
			{ attended: false, seat: { at: start - DAY_MS, viaWaitlist: false } },
		]);
		const rows = leadBars([event({ lead, gotSeat, registered: 2 })]);
		expect(rows).toEqual([{ label: "Under 2 dager", value: 0.5, seats: 2, events: 1 }]);
		expect(gotSeatBars([event({ lead, gotSeat })]).map((row) => row.label)).toEqual([
			"Meldte seg på og fikk plass",
		]);
		expect(leadBars([event({ lead, gotSeat, fullyRecorded: false })])).toEqual([]);
	});

	it("groups reminders as sent, not sent and unknown", () => {
		expect(reminderGroupOf({ sent: true, trackedSince: null, eventStart: 5 })).toBe(0);
		expect(reminderGroupOf({ sent: false, trackedSince: 1, eventStart: 5 })).toBe(1);
		expect(reminderGroupOf({ sent: false, trackedSince: 10, eventStart: 5 })).toBe(2);
		expect(reminderGroupOf({ sent: false, trackedSince: null, eventStart: 5 })).toBe(2);
		const facts = tallyReminder(
			1,
			new Set(["u1", "u2", "u3"]),
			new Map([
				["u1", true],
				["u2", false],
			]),
		);
		expect(facts).toEqual({ group: 1, held: 3, kept: 2, attended: 1 });
		const rows = reminderBars([
			event({ reminder: { group: 0, held: 10, kept: 8, attended: 6 } }),
			event({ reminder: { group: 2, held: 4, kept: 4, attended: 4 } }),
		]);
		expect(rows).toEqual([
			{ label: "Påminnelse sendt", value: 0.75, cancelled: 0.2, seats: 10, events: 1 },
			{ label: "Ukjent om påminnelsen ble sendt", value: 1, cancelled: null, seats: 4, events: 1 },
		]);
	});
});

describe("students", () => {
	it("counts distinct registrants and those with more than one event", () => {
		expect(distinctAndRepeat([["a", "b"], ["a", "c", "c"], ["d"]])).toEqual({
			students: 4,
			repeaters: 1,
			events: 3,
		});
	});

	it("finds no-shows from students who had an earlier no-show", () => {
		const result = repeatNoShows([
			{ start: 3, registrants: ["a", "b"], noShowUsers: ["a"] },
			{ start: 1, registrants: ["a", "c"], noShowUsers: ["a", "c"] },
			{ start: 2, registrants: ["a", "b"], noShowUsers: [] },
		]);
		expect(result).toEqual({ noShows: 3, repeats: 1, seats: 6, repeaterSeats: 3 });
	});
});

describe("budget range", () => {
	it("gives a range where offers compete for one date", () => {
		expect(
			offerRange([
				{ date: "2027-02-02", priceOre: 100 },
				{ date: "2027-02-02", priceOre: 150 },
				{ date: "2027-02-04", priceOre: 80 },
			]),
		).toEqual({ low: 180, high: 230, competingDates: ["2027-02-02"] });
		expect(offerRange([])).toEqual({ low: 0, high: 0, competingDates: [] });
	});
});
