import { addOsloDays, getEventPlanningTime, getFeedbackRoundTime } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

const parseTimestamp = (iso: string) => Date.parse(iso);

describe("addOsloDays", () => {
	it.each([
		["the Oslo day, not the UTC day", "2026-01-10T23:30:00Z", 0, "2026-01-11"],
		["forward over the start of summer time", "2026-03-28T23:30:00Z", 1, "2026-03-30"],
		["back over the start of summer time", "2026-03-29T22:30:00Z", -2, "2026-03-28"],
		["forward over the end of summer time", "2026-10-24T22:30:00Z", 1, "2026-10-26"],
		["back over the end of summer time", "2026-10-25T23:30:00Z", -2, "2026-10-24"],
		["over a leap day and a year", "2027-12-31T12:00:00Z", 60, "2028-02-29"],
	])("counts %s", (_name, moment, days, expected) => {
		expect(addOsloDays(parseTimestamp(moment), days)).toBe(expected);
	});
});

it("keeps planning at 09:00 Oslo on both sides of a clock change", () => {
	const postSpringTimestamp = parseTimestamp("2026-03-31T14:00:00Z");
	expect(getEventPlanningTime(postSpringTimestamp, 3)).toBe(parseTimestamp("2026-03-28T08:00:00Z"));
	expect(getEventPlanningTime(postSpringTimestamp, 2)).toBe(parseTimestamp("2026-03-29T07:00:00Z"));
	const preAutumnTimestamp = parseTimestamp("2026-10-24T14:00:00Z");
	expect(getEventPlanningTime(preAutumnTimestamp, 0)).toBe(parseTimestamp("2026-10-24T07:00:00Z"));
	expect(getEventPlanningTime(preAutumnTimestamp, -1)).toBe(parseTimestamp("2026-10-25T08:00:00Z"));
});

it("keeps feedback rounds at the opening time on both sides of a clock change", () => {
	expect(getFeedbackRoundTime(parseTimestamp("2026-03-27T07:00:00Z"), 1)).toBe(
		parseTimestamp("2026-03-28T07:00:00Z"),
	);
	expect(getFeedbackRoundTime(parseTimestamp("2026-03-27T07:00:00Z"), 3)).toBe(
		parseTimestamp("2026-03-30T06:00:00Z"),
	);
	expect(getFeedbackRoundTime(parseTimestamp("2026-10-23T06:00:00Z"), 1)).toBe(
		parseTimestamp("2026-10-24T06:00:00Z"),
	);
	expect(getFeedbackRoundTime(parseTimestamp("2026-10-23T06:00:00Z"), 3)).toBe(
		parseTimestamp("2026-10-26T07:00:00Z"),
	);
});
