import {
	calculateAttendanceOutcomes,
	calculateProgramReach,
	formatShortProgramName,
	type ReachGroup,
} from "@workspace/shared/insight";
import { describe, expect, it } from "vitest";

function group(overrides: Partial<ReachGroup> = {}): ReachGroup {
	return {
		cohort: "Bachelor 1. år",
		program: "Data science",
		registered: 0,
		population: 100,
		withPrikk: 0,
		attended: 0,
		missed: 0,
		...overrides,
	};
}

describe("attendance outcomes", () => {
	const missed = { registrants: ["bo"], attended: [] };
	const attended = { registrants: ["bo"], attended: ["bo"] };
	const unrecorded = { registrants: ["bo"], attended: null };

	it.each([
		{ events: [missed], outcome: "missed" },
		{ events: [missed, missed], outcome: "missed" },
		{ events: [unrecorded], outcome: "undecided" },
		{ events: [missed, unrecorded], outcome: "undecided" },
		{ events: [unrecorded, missed], outcome: "undecided" },
		{ events: [missed, attended], outcome: "attended" },
		{ events: [attended, unrecorded], outcome: "attended" },
	])("is $outcome for $events", ({ events, outcome }) => {
		expect(calculateAttendanceOutcomes(events, { isComplete: true })("bo")).toBe(outcome);
	});

	it("ignores unrecorded events the student was not registered for", () => {
		const unknownEvent = { registrants: ["ada"], attended: null };
		expect(calculateAttendanceOutcomes([missed, unknownEvent], { isComplete: true })("bo")).toBe(
			"missed",
		);
	});

	it("never claims a miss when an event could not be counted", () => {
		expect(calculateAttendanceOutcomes([missed], { isComplete: false })("bo")).toBe("undecided");
		expect(calculateAttendanceOutcomes([attended], { isComplete: false })("bo")).toBe("attended");
	});
});

describe("program reach", () => {
	it("puts the program with the lowest share of attending students first", () => {
		const { programs } = calculateProgramReach([
			group({ program: "Høy", registered: 60, attended: 50, population: 100 }),
			group({ program: "Lav", registered: 60, attended: 50, population: 400 }),
			group({ program: "Ingen", population: 30 }),
		]);
		expect(programs.map(({ label }) => label)).toEqual(["Ingen", "Lav", "Høy"]);
	});

	it("adds up every year and separates students without recorded attendance", () => {
		const { programs } = calculateProgramReach([
			group({ registered: 10, attended: 6, missed: 1, population: 40 }),
			group({ cohort: "Master 4. år", registered: 5, attended: 2, missed: 2, population: 20 }),
		]);
		expect(programs).toEqual([
			{ label: "Data science", attended: 8, missed: 3, undecided: 4, population: 60 },
		]);
	});

	it("keeps programs under 20 students and single courses last whatever their share", () => {
		const { programs, small } = calculateProgramReach([
			group({ program: "Enkeltemne(r)", population: 70 }),
			group({ program: "Nitten", population: 19 }),
			group({ program: "Tjue", attended: 20, registered: 20, population: 20 }),
		]);
		expect(programs.map(({ label }) => label)).toEqual(["Tjue"]);
		expect(small.map(({ label }) => label)).toEqual(["Enkeltemne(r)", "Nitten"]);
	});

	it("judges program size on all years when only one is shown", () => {
		const { programs, small } = calculateProgramReach(
			[
				group({ population: 5, registered: 1, attended: 1 }),
				group({ cohort: "Master 4. år", population: 50 }),
			],
			"Bachelor 1. år",
		);
		expect(programs).toEqual([
			{ label: "Data science", attended: 1, missed: 0, undecided: 0, population: 5 },
		]);
		expect(small).toEqual([]);
	});

	it("drops the shared prefix from program names", () => {
		expect(formatShortProgramName("Informatikk: språkteknologi")).toBe("Språkteknologi");
		expect(formatShortProgramName("Informatikk (årsenhet)")).toBe("Informatikk (årsenhet)");
	});
});
