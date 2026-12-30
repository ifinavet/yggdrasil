import { describe, expect, it } from "vitest";
import { findNextEventMonth, splitUpcomingPast } from "./events-feed";

const now = Date.UTC(2026, 9, 15, 12);
const createEvent = (day: number) => ({ eventStart: Date.UTC(2026, 9, day, 12) });

describe("splitUpcomingPast", () => {
	it("sorts upcoming soonest first and past newest first", () => {
		const events = [createEvent(1), createEvent(28), createEvent(20), createEvent(10)];
		expect(splitUpcomingPast(events, now)).toEqual({
			upcoming: [createEvent(20), createEvent(28)],
			past: [createEvent(10), createEvent(1)],
		});
	});

	it("treats an event starting right now as upcoming", () => {
		expect(splitUpcomingPast([createEvent(14), createEvent(15)], now)).toEqual({
			upcoming: [createEvent(15)],
			past: [createEvent(14)],
		});
	});

	it("keeps a month with only past events newest first", () => {
		expect(splitUpcomingPast([createEvent(1), createEvent(5), createEvent(3)], now)).toEqual({
			upcoming: [],
			past: [createEvent(5), createEvent(3), createEvent(1)],
		});
	});

	it("does not mutate the input", () => {
		const events = [createEvent(28), createEvent(20)];
		splitUpcomingPast(events, now);
		expect(events).toEqual([createEvent(28), createEvent(20)]);
	});

	it("returns empty lists for no events", () => {
		expect(splitUpcomingPast([], now)).toEqual({ upcoming: [], past: [] });
	});
});

describe("findNextEventMonth", () => {
	const september = { eventStart: Date.UTC(2026, 8, 24, 12) };
	const november = { eventStart: Date.UTC(2026, 10, 5, 12) };

	it("skips a month whose events are all past", () => {
		expect(findNextEventMonth({ september: [september], oktober: [createEvent(20)] }, now)).toBe(
			"oktober",
		);
	});

	it("picks the month of the soonest upcoming event regardless of key order", () => {
		expect(findNextEventMonth({ november: [november], oktober: [createEvent(28)] }, now)).toBe(
			"oktober",
		);
	});

	it("returns undefined when nothing is upcoming", () => {
		expect(
			findNextEventMonth({ september: [september], oktober: [createEvent(1)] }, now),
		).toBeUndefined();
	});

	it("uses the Oslo month for events near midnight", () => {
		const osloNovemberFirst = { eventStart: Date.UTC(2026, 9, 31, 23, 30) };
		expect(findNextEventMonth({ oktober: [osloNovemberFirst] }, now)).toBe("november");
	});
});
