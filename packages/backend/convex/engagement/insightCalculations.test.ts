import { isRevokedPoint } from "@workspace/shared/constants";
import {
	buildFillTimeBars,
	buildFoodBuckets,
	buildLeadBars,
	buildMonotonePath,
	buildProductBuckets,
	buildReminderBars,
	buildSeatAcquisitionBars,
	calculateBucketDemand,
	calculateLastYearValue,
	calculateOfferValueRange,
	calculateReturnRates,
	calculateSemesterValues,
	collectFirstTimers,
	collectSemesterStarts,
	countRepeatNoShows,
	countRepeatPrikk,
	countSemesterPrikker,
	countStudents,
	getAttendance,
	getAverageTurnout,
	getCapacity,
	getCompanyKind,
	getDemand,
	getFillTime,
	getFinalSeat,
	getOutcome,
	getSameDateLastYear,
	getWeekBucket,
	type InsightEvent,
	isPrikkSemesterMeasured,
	listInsightSemesters,
	listOffers,
	parseSemesterCode,
	poolAttendanceByBucket,
	SIZE_BUCKETS,
	sampleEvenPoints,
	tallyReminder,
	tallySeats,
} from "@workspace/shared/insight";
import { DAY_MS, formatSemesterCode, getEventSemesterRange, HOUR_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

const parseTime = Date.parse;

function buildEvent(overrides: Partial<InsightEvent> = {}): InsightEvent {
	return {
		id: "e",
		start: parseTime("2026-09-10T16:00Z"),
		limit: 10,
		registered: 10,
		waitlist: 0,
		pending: 0,
		showedUp: 8,
		fullyRecorded: true,
		turnoutKnown: true,
		isArchived: false,
		product: "Bedpres",
		companyId: "c1",
		companyName: "Alfa",
		companyFirstStart: parseTime("2025-01-10T00:00Z"),
		food: "Pizza",
		lead: [],
		gotSeat: [],
		reminder: null,
		late: 0,
		noShows: 0,
		lateUnregistrations: 0,
		filledAt: null,
		opensAt: parseTime("2026-08-20T08:00Z"),
		offers: [0, 0, 0],
		...overrides,
	};
}

describe("semesters", () => {
	it("starts at våren 2013 and ends with the open semester", () => {
		const codes = listInsightSemesters(parseTime("2026-12-10T10:00Z")).map(formatSemesterCode);
		expect(codes).toHaveLength(28);
		expect([codes[0], codes[1], codes.at(-1)]).toEqual(["V13", "H13", "H26"]);
	});

	it("rejects codes before våren 2013 and malformed codes", () => {
		expect(parseSemesterCode("H12")).toBeNull();
		expect(parseSemesterCode("x")).toBeNull();
		expect(parseSemesterCode(null)).toBeNull();
		expect(parseSemesterCode("H26")).toEqual({ semester: "høst", year: 2026 });
	});

	it("maps the same date one year earlier", () => {
		expect(getSameDateLastYear(parseTime("2026-12-10T10:00Z"))).toBe(
			parseTime("2025-12-10T10:00Z"),
		);
	});
});

describe("attendance", () => {
	it("pools showed up over registered on events with every seat marked", () => {
		const result = getAttendance([
			buildEvent({ registered: 10, showedUp: 9 }),
			buildEvent({ registered: 30, showedUp: 21 }),
			buildEvent({ registered: 50, showedUp: 0, fullyRecorded: false }),
		]);
		expect(result).toEqual({ rate: 30 / 40, attended: 30, eligible: 2, held: 3, seats: 40 });
	});

	it("has no rate when no event qualifies", () => {
		expect(getAttendance([buildEvent({ fullyRecorded: false })]).rate).toBeNull();
		expect(getAttendance([]).rate).toBeNull();
	});

	it("groups attendance by week in the semester using the first event as the start", () => {
		const first = parseTime("2026-08-20T16:00Z");
		const events = [
			buildEvent({ id: "a", start: first, registered: 10, showedUp: 10 }),
			buildEvent({ id: "b", start: first + 8 * DAY_MS, registered: 10, showedUp: 5 }),
			buildEvent({ id: "c", start: first + 100 * DAY_MS, registered: 10, showedUp: 0 }),
		];
		const starts = collectSemesterStarts(events);
		const rows = poolAttendanceByBucket(events, ["1", "2", "3", "4"], (e) =>
			getWeekBucket(e, starts),
		);
		expect(rows.map((row) => [row.label, row.attended, row.seats, row.events])).toEqual([
			["1", 15, 20, 2],
			["4", 0, 10, 1],
		]);
	});

	it("groups by product and food with an unknown food bucket", () => {
		const events = [
			buildEvent({ product: "Kodekveld", food: null }),
			buildEvent({ product: "Bedpres", food: "Taco" }),
		];
		expect(buildProductBuckets(events).labels).toEqual(["Bedpres", "Kodekveld"]);
		expect(buildFoodBuckets(events).labels).toEqual(["Taco", "Ukjent mat"]);
	});
});

describe("demand", () => {
	it("divides registered, waitlist and pending offers by seats", () => {
		const result = getDemand([
			buildEvent({ limit: 10, registered: 10, waitlist: 4, pending: 1 }),
			buildEvent({ limit: 10, registered: 5, waitlist: 0, pending: 0 }),
		]);
		expect(result.demand).toBe(20 / 20);
		expect(result.fill).toBe(15 / 20);
		expect(
			getCapacity([buildEvent({ limit: 10, registered: 4, waitlist: 2, pending: 1 })]),
		).toMatchObject({
			unused: 6,
			queue: 3,
		});
	});

	it("never counts a full event as unused seats", () => {
		expect(getCapacity([buildEvent({ limit: 5, registered: 7 })]).unused).toBe(0);
	});

	it("separates companies with an earlier semester from first-time companies", () => {
		const spring = getEventSemesterRange("høst", 2026).start;
		expect(getCompanyKind(buildEvent({ companyFirstStart: spring - DAY_MS }))).toBe(0);
		expect(getCompanyKind(buildEvent({ companyFirstStart: spring + DAY_MS }))).toBe(1);
		const rows = calculateBucketDemand(
			[buildEvent({ companyFirstStart: spring + DAY_MS })],
			["før", "første"],
			getCompanyKind,
		);
		expect(rows.map((row) => row.label)).toEqual(["første"]);
	});
});

describe("same-date comparison", () => {
	it("only counts last year's events up to the same date", () => {
		const events = [
			buildEvent({ id: "early", start: parseTime("2025-10-01T16:00Z"), registered: 10, limit: 10 }),
			buildEvent({ id: "late", start: parseTime("2025-12-15T16:00Z"), registered: 0, limit: 10 }),
		];
		const marker = calculateLastYearValue(events, parseTime("2026-12-10T10:00Z"), getDemand);
		expect(marker?.value.events).toBe(1);
		expect(marker?.value.demand).toBe(1);
	});

	it("builds one point per semester and flags the open one", () => {
		const semesters = listInsightSemesters(parseTime("2026-12-10T10:00Z"));
		const points = calculateSemesterValues([buildEvent()], semesters, (own) => own.length);
		expect(points.at(-1)).toMatchObject({ open: true, value: 1 });
		expect(points[0]).toMatchObject({ open: false, value: 0 });
	});
});

describe("seat facts", () => {
	const start = parseTime("2026-09-20T16:00Z");

	it("reconstructs the final uninterrupted seat from the log", () => {
		expect(
			getFinalSeat([
				{ at: 1, change: "registered", logged: true },
				{ at: 2, change: "unregistered", logged: true },
				{ at: 5, change: "waitlisted", logged: true },
				{ at: 9, change: "offered", logged: true },
				{ at: 10, change: "accepted", logged: true },
			]),
		).toEqual({ at: 10, viaWaitlist: true });
		expect(
			getFinalSeat([
				{ at: 1, change: "registered", logged: true },
				{ at: 2, change: "unregistered", logged: true },
			]),
		).toBeNull();
		expect(getFinalSeat([{ at: 1, change: "registered", logged: false }])).toBeNull();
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
		const rows = buildLeadBars([buildEvent({ lead, gotSeat, registered: 2 })]);
		expect(rows).toEqual([{ label: "Siste 2 dager", seats: 2, attended: 1, events: 1 }]);
		expect(
			buildSeatAcquisitionBars([buildEvent({ lead, gotSeat })]).map((row) => row.label),
		).toEqual(["Fikk plass med en gang"]);
		expect(buildLeadBars([buildEvent({ lead, gotSeat, fullyRecorded: false })])).toEqual([]);
	});

	it("tallies reminders as sent or not sent", () => {
		const facts = tallyReminder(
			1,
			new Set(["u1", "u2", "u3"]),
			new Map([
				["u1", true],
				["u2", false],
			]),
		);
		expect(facts).toEqual({ group: 1, held: 3, kept: 2, attended: 1 });
		const rows = buildReminderBars([
			buildEvent({ reminder: { group: 0, held: 10, kept: 8, attended: 6 } }),
			buildEvent({ reminder: { group: 1, held: 4, kept: 4, attended: 4 } }),
			buildEvent({ reminder: null }),
		]);
		expect(rows).toEqual([
			{ label: "Fikk påminnelse", seats: 10, attended: 6, cancelled: 2, events: 1 },
			{ label: "Fikk ikke påminnelse", seats: 4, attended: 4, cancelled: 0, events: 1 },
		]);
	});
});

const LOGGED = parseTime("2026-11-02T08:00Z");

describe("outcomes", () => {
	it("splits every seat into attended, late, no-show and late unregistration", () => {
		const events = [
			buildEvent({
				start: LOGGED + 14 * DAY_MS,
				opensAt: LOGGED,
				registered: 10,
				showedUp: 8,
				late: 2,
				noShows: 2,
				lateUnregistrations: 2,
			}),
			buildEvent({
				start: LOGGED + 15 * DAY_MS,
				opensAt: LOGGED,
				registered: 10,
				showedUp: 9,
				late: 0,
				noShows: 1,
				lateUnregistrations: 0,
			}),
			buildEvent({ registered: 10, showedUp: 5, late: 0, noShows: 5, fullyRecorded: false }),
		];
		expect(getOutcome(events)).toMatchObject({
			seats: 22,
			onTime: 15,
			late: 2,
			noShows: 3,
			lateUnregistered: 2,
			eligible: 2,
			held: 3,
		});
	});

	it("measures the split only on logged events when a semester mixes logged and unlogged events", () => {
		const logged = buildEvent({
			start: LOGGED + 14 * DAY_MS,
			opensAt: LOGGED,
			registered: 50,
			showedUp: 45,
			noShows: 5,
			lateUnregistrations: 5,
		});
		const unloggedEvent = buildEvent({
			start: parseTime("2026-09-10T16:00Z"),
			registered: 50,
			showedUp: 50,
		});
		expect(getOutcome([logged, unloggedEvent])).toMatchObject({
			seats: 55,
			onTime: 45,
			noShows: 5,
			lateUnregistered: 5,
			unregistrationsKnown: true,
			eligible: 1,
			held: 2,
		});
	});

	it("leaves late unregistrations out for events before the registration log", () => {
		const unloggedEvent = buildEvent({
			start: parseTime("2026-09-10T16:00Z"),
			registered: 10,
			showedUp: 9,
			noShows: 1,
			lateUnregistrations: 4,
		});
		expect(getOutcome([unloggedEvent])).toMatchObject({
			seats: 10,
			lateUnregistered: 0,
			unregistrationsKnown: false,
		});
	});
});

describe("fill time and offers", () => {
	const opened = LOGGED;
	it("takes the median hours from opening to full among logged events that filled", () => {
		const buildFilledEvent = (hours: number | null, opensAt = opened) =>
			buildEvent({ opensAt, filledAt: hours === null ? null : opensAt + hours * HOUR_MS });
		expect(
			getFillTime([
				buildFilledEvent(2),
				buildFilledEvent(10),
				buildFilledEvent(4),
				buildFilledEvent(null),
			]),
		).toEqual({
			median: 4,
			filled: 3,
			events: 4,
			share: 0.75,
		});
		expect(getFillTime([buildFilledEvent(3), buildFilledEvent(5)]).median).toBe(4);
	});

	it("ignores events that opened before the registration log", () => {
		const old = buildEvent({
			opensAt: parseTime("2026-08-20T08:00Z"),
			filledAt: parseTime("2026-08-21T08:00Z"),
		});
		expect(getFillTime([old])).toEqual({ median: null, filled: 0, events: 0, share: null });
		expect(listOffers([buildEvent({ opensAt: old.opensAt, offers: [3, 2, 1] })])).toEqual({
			accepted: 0,
			expired: 0,
			declined: 0,
			events: 0,
		});
	});

	it("sums offer outcomes and groups the median by bucket", () => {
		const events = [
			buildEvent({
				opensAt: opened,
				offers: [2, 1, 0],
				filledAt: opened + 6 * HOUR_MS,
				product: "A",
			}),
			buildEvent({
				opensAt: opened,
				offers: [1, 0, 3],
				filledAt: opened + 2 * HOUR_MS,
				product: "A",
			}),
			buildEvent({ opensAt: opened, filledAt: opened + 9 * HOUR_MS, product: "B" }),
		];
		expect(listOffers(events)).toEqual({ accepted: 3, expired: 1, declined: 3, events: 3 });
		const products = buildProductBuckets(events);
		expect(buildFillTimeBars(events, products.labels, products.bucketIndex)).toEqual([
			{ label: "A", value: 4, seats: 20, events: 2 },
			{ label: "B", value: 9, seats: 10, events: 1 },
		]);
	});
});

describe("archived events", () => {
	const archived = buildEvent({
		isArchived: true,
		limit: 0,
		registered: 50,
		showedUp: 40,
		noShows: 10,
		product: null,
		food: null,
	});
	const uncounted = buildEvent({
		isArchived: true,
		fullyRecorded: false,
		turnoutKnown: false,
		limit: 0,
		registered: 0,
		showedUp: 0,
	});
	const events = [buildEvent(), archived, uncounted];

	it("counts their turnout, but not their unknown seats", () => {
		expect(getAverageTurnout(events)).toEqual({ average: 24, measuredCount: 2, heldCount: 3 });
		expect(getAttendance(events)).toMatchObject({ attended: 48, seats: 60, eligible: 2 });
		expect(getDemand(events)).toMatchObject({ seats: 10, wanted: 10, events: 1 });
		expect(getDemand([archived])).toMatchObject({ demand: null, events: 0 });
		expect(getCapacity(events)).toEqual({ unused: 0, queue: 0, events: 1 });
	});

	it("does not know who came late", () => {
		expect(getOutcome([archived])).toMatchObject({ latenessKnown: false, noShows: 10 });
		expect(getOutcome(events).latenessKnown).toBe(true);
	});

	it.each([
		{ name: "product", buckets: buildProductBuckets(events), labels: ["Bedpres"] },
		{ name: "food", buckets: buildFoodBuckets(events), labels: ["Pizza"] },
	])("are left out by $name", ({ buckets, labels }) => {
		expect(buckets.labels).toEqual(labels);
		expect(buckets.bucketIndex(archived)).toBeNull();
	});

	it("have no size without a known limit", () => {
		expect(SIZE_BUCKETS.bucketIndex(archived)).toBeNull();
		expect(SIZE_BUCKETS.bucketIndex({ ...archived, limit: 60 })).toBe(1);
	});
});

describe("company return", () => {
	it("counts companies that came back the next semester or within a year and skips unfinished ones", () => {
		const semesters = listInsightSemesters(parseTime("2026-12-10T10:00Z"));
		const open = semesters.at(-1) as (typeof semesters)[number];
		const events = [
			buildEvent({ companyId: "a", start: parseTime("2025-03-10T16:00Z") }),
			buildEvent({ companyId: "b", start: parseTime("2025-03-11T16:00Z") }),
			buildEvent({ companyId: "a", start: parseTime("2025-09-10T16:00Z") }),
			buildEvent({ companyId: "b", start: parseTime("2026-03-10T16:00Z") }),
		];
		const spring = { semester: "vår", year: 2025 } as const;
		expect(calculateReturnRates(events, spring, open)).toEqual({
			companies: 2,
			returned: 1,
			returnedWithinYear: 2,
		});
		expect(calculateReturnRates(events, { semester: "høst", year: 2025 }, open)).toEqual({
			companies: 1,
			returned: 0,
			returnedWithinYear: null,
		});
		expect(calculateReturnRates(events, { semester: "høst", year: 2026 }, open)).toBeNull();
		expect(calculateReturnRates(events, { semester: "vår", year: 2026 }, open)).toBeNull();
	});

	it("is unknown when the following semester has no events", () => {
		const semesters = listInsightSemesters(parseTime("2026-12-10T10:00Z"));
		const open = semesters.at(-1) as (typeof semesters)[number];
		const events = [
			buildEvent({ start: parseTime("2013-03-10T16:00Z") }),
			buildEvent({ start: parseTime("2013-09-10T16:00Z") }),
			buildEvent({ start: parseTime("2015-03-10T16:00Z") }),
		];
		expect(calculateReturnRates(events, { semester: "vår", year: 2013 }, open)).toEqual({
			companies: 1,
			returned: 1,
			returnedWithinYear: null,
		});
		expect(calculateReturnRates(events, { semester: "høst", year: 2013 }, open)).toBeNull();
	});
});

describe("first timers", () => {
	it("marks registrants without an earlier event and skips the first semester", () => {
		const list = (id: string, start: string, registrants: string[]) => ({
			id,
			start: parseTime(start),
			registrants,
		});
		const result = collectFirstTimers([
			list("e3", "2025-03-10T16:00Z", ["a", "b", "c"]),
			list("e1", "2024-03-10T16:00Z", ["a"]),
			list("e2", "2024-10-10T16:00Z", ["a", "b"]),
		]);
		expect(result.has("e1")).toBe(false);
		expect([...(result.get("e2") ?? [])]).toEqual(["b"]);
		expect([...(result.get("e3") ?? [])]).toEqual(["c"]);
	});
});

describe("curve paths", () => {
	it("samples evenly and ends on the last point", () => {
		const samples = sampleEvenPoints(
			[
				{ x: 0, y: 0 },
				{ x: 0.5, y: 10 },
				{ x: 1, y: 10 },
			],
			0,
			1,
			4,
		);
		expect(samples.map((point) => point.y)).toEqual([0, 5, 10, 10, 10]);
	});

	it("draws a monotone path that never overshoots the data", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 1, y: 10 },
			{ x: 2, y: 10 },
			{ x: 3, y: 20 },
		];
		const numbers = (buildMonotonePath(points).match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
		const ys = numbers.filter((_, index) => index % 2 === 1);
		expect(Math.max(...ys)).toBeLessThanOrEqual(20);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
		expect(buildMonotonePath([])).toBe("");
	});
});

describe("students", () => {
	it("counts distinct registrants and those with more than one event", () => {
		expect(countStudents([["a", "b"], ["a", "c", "c"], ["d"]])).toEqual({
			students: 4,
			repeaters: 1,
			events: 3,
		});
	});

	it("finds no-shows from students who had an earlier no-show", () => {
		const result = countRepeatNoShows([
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
			calculateOfferValueRange([
				{ date: "2027-02-02", priceOre: 100 },
				{ date: "2027-02-02", priceOre: 150 },
				{ date: "2027-02-04", priceOre: 80 },
			]),
		).toEqual({ low: 180, high: 230, competingDates: ["2027-02-02"] });
		expect(calculateOfferValueRange([])).toEqual({ low: 0, high: 0, competingDates: [] });
	});
});

describe("prikker", () => {
	const autumn = getEventSemesterRange("høst", 2026);
	const spring = getEventSemesterRange("vår", 2026);
	const buildPrikkRow = (userId: string, at: number, severity = 1) => ({ userId, at, severity });

	it("keeps expired prikker in history and drops revoked ones", () => {
		expect(isRevokedPoint({})).toBe(false);
		expect(isRevokedPoint({ removalReason: "expired" })).toBe(false);
		expect(isRevokedPoint({ removalReason: "removed_by_admin" })).toBe(true);
		expect(isRevokedPoint({ removalReason: "attendance_corrected" })).toBe(true);
	});

	it("sums severity per semester and counts registered students with a prikk once", () => {
		const prikkerByCode = countSemesterPrikker(
			[
				buildPrikkRow("a", autumn.start + 1, 2),
				buildPrikkRow("a", autumn.start + 2),
				buildPrikkRow("b", autumn.start + 3),
				buildPrikkRow("c", autumn.start + 4),
				buildPrikkRow("a", spring.start + 1),
			],
			(code) => (code === "H26" ? new Set(["a", "b"]) : new Set(["a"])),
		);
		expect(prikkerByCode.get("H26")).toEqual({ code: "H26", prikker: 5, studentsWithPrikk: 2 });
		expect(prikkerByCode.get("V26")).toEqual({ code: "V26", prikker: 1, studentsWithPrikk: 1 });
	});

	it("measures only semesters that start after the earliest stored prikk", () => {
		const measuredFrom = spring.start + DAY_MS;
		expect(isPrikkSemesterMeasured({ semester: "høst", year: 2026 }, measuredFrom)).toBe(true);
		expect(isPrikkSemesterMeasured({ semester: "vår", year: 2026 }, measuredFrom)).toBe(false);
	});

	it("splits students with a prikk into earlier and first", () => {
		const split = countRepeatPrikk(
			[
				buildPrikkRow("a", spring.start + 1),
				buildPrikkRow("a", autumn.start + 1),
				buildPrikkRow("b", autumn.start + 2),
				buildPrikkRow("c", autumn.start + 3),
				buildPrikkRow("c", autumn.start + 4),
				buildPrikkRow("d", spring.start + 2),
			],
			{ semester: "høst", year: 2026 },
			new Set(["a", "b", "c", "d"]),
		);
		expect(split).toEqual({ withEarlier: 1, first: 2 });
	});
});
