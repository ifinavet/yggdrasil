import {
	DATE_PATTERNS,
	EVENT_SEMESTER_LABELS,
	formatDay,
	formatOsloDate,
	formatOsloMonthName,
	formatOsloToday,
	getDayTerm,
	getEventSemester,
	getEventSemesterRange,
	getLatestSemester,
	getOsloDay,
	hasSemesterEnded,
	isEventSemester,
	isSemesterRunning,
	MONTH_NAMES,
	toIsoDay,
} from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("getEventSemester", () => {
	it("places July in spring and August in autumn", () => {
		expect(getEventSemester(Date.parse("2026-07-15T12:00:00Z"))).toEqual({
			semester: "vår",
			year: 2026,
		});
		expect(getEventSemester(Date.parse("2026-08-15T12:00:00Z"))).toEqual({
			semester: "høst",
			year: 2026,
		});
	});

	it("reads the Oslo calendar, not UTC, at the semester and year boundaries", () => {
		expect(getEventSemester(Date.parse("2026-07-31T22:30:00Z")).semester).toBe("høst");
		expect(getEventSemester(Date.parse("2026-12-31T23:30:00Z"))).toEqual({
			semester: "vår",
			year: 2027,
		});
	});
});

describe("isSemesterRunning", () => {
	it("runs from January 15 through December 15 in Oslo", () => {
		expect(isSemesterRunning(Date.parse("2026-12-15T22:30:00Z"))).toBe(true);
		expect(isSemesterRunning(Date.parse("2026-12-15T23:30:00Z"))).toBe(false);
		expect(isSemesterRunning(Date.parse("2027-01-14T22:30:00Z"))).toBe(false);
		expect(isSemesterRunning(Date.parse("2027-01-14T23:30:00Z"))).toBe(true);
	});
});

describe("hasSemesterEnded", () => {
	it.each([
		["spring", "2026-06-15T21:59:00Z", false],
		["spring", "2026-06-15T22:00:00Z", true],
		["autumn", "2026-06-30T12:00:00Z", false],
		["autumn", "2026-12-15T22:59:00Z", false],
		["autumn", "2026-12-15T23:00:00Z", true],
	] as const)("%s at %s: %s", (term, now, ended) => {
		expect(hasSemesterEnded({ year: 2026, term }, Date.parse(now))).toBe(ended);
	});
});

describe("getLatestSemester", () => {
	it("stays on autumn over New Year until spring starts", () => {
		const autumn = { semester: "høst", year: 2026 };
		expect(getLatestSemester(Date.parse("2026-12-26T12:00:00Z"))).toEqual(autumn);
		expect(getLatestSemester(Date.parse("2027-01-10T12:00:00Z"))).toEqual(autumn);
		expect(getLatestSemester(Date.parse("2027-01-15T12:00:00Z"))).toEqual({
			semester: "vår",
			year: 2027,
		});
	});
});

describe("getEventSemesterRange", () => {
	it("covers spring from Oslo midnight on January 1 until August 1", () => {
		expect(getEventSemesterRange("vår", 2026)).toEqual({
			start: Date.parse("2025-12-31T23:00:00Z"),
			end: Date.parse("2026-07-31T22:00:00Z"),
		});
	});

	it("covers autumn from August 1 until the next year starts in Oslo", () => {
		expect(getEventSemesterRange("høst", 2026)).toEqual({
			start: Date.parse("2026-07-31T22:00:00Z"),
			end: Date.parse("2026-12-31T23:00:00Z"),
		});
	});
});

describe("semester boundary in Oslo time", () => {
	it.each([
		["2026-07-31T21:59:59Z", "vår", "spring", "2026-07-31"],
		["2026-07-31T22:00:00Z", "høst", "autumn", "2026-08-01"],
		["2026-12-31T22:59:59Z", "høst", "autumn", "2026-12-31"],
		["2026-12-31T23:00:00Z", "vår", "spring", "2027-01-01"],
	] as const)("puts %s in %s and agrees with the planning term", (moment, semester, term, day) => {
		const epoch = Date.parse(moment);
		expect(getOsloDay(epoch)).toBe(day);
		expect(getEventSemester(epoch).semester).toBe(semester);
		expect(getDayTerm(day).term).toBe(term);
		expect(getDayTerm(day).year).toBe(getEventSemester(epoch).year);
	});

	it("starts and ends the event semester ranges on the days the planning term changes", () => {
		const autumn = getEventSemesterRange("høst", 2026);
		expect(getDayTerm(getOsloDay(autumn.start - 1)).term).toBe("spring");
		expect(getDayTerm(getOsloDay(autumn.start)).term).toBe("autumn");
		expect(getDayTerm(getOsloDay(autumn.end - 1)).term).toBe("autumn");
		expect(getDayTerm(getOsloDay(autumn.end)).term).toBe("spring");
	});
});

describe("month names", () => {
	it("lists the Norwegian months in calendar order", () => {
		expect(MONTH_NAMES).toHaveLength(12);
		expect(MONTH_NAMES[0]).toBe("januar");
		expect(MONTH_NAMES[11]).toBe("desember");
	});

	it("names the Oslo month of a moment", () => {
		expect(formatOsloMonthName(Date.parse("2026-08-31T22:30:00Z"))).toBe("september");
	});
});

describe("isEventSemester", () => {
	it("accepts only vår and høst", () => {
		expect(isEventSemester("vår")).toBe(true);
		expect(isEventSemester("høst")).toBe(true);
		expect(isEventSemester("Vår")).toBe(false);
		expect(isEventSemester(null)).toBe(false);
		expect(isEventSemester(undefined)).toBe(false);
	});

	it("has a display label for every semester", () => {
		expect(EVENT_SEMESTER_LABELS).toEqual({ vår: "Vår", høst: "Høst" });
	});
});

describe("formatOsloToday", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("formats today's Oslo date as dd.MM.yyyy", () => {
		vi.useFakeTimers();
		vi.setSystemTime(Date.parse("2026-12-31T23:30:00Z"));

		expect(formatOsloToday()).toBe("01.01.2027");
	});
});

describe("formatOsloDate", () => {
	it("shows Oslo wall-clock time in summer", () => {
		expect(formatOsloDate(Date.parse("2026-07-01T10:15:00Z"), DATE_PATTERNS.time)).toBe("12:15");
	});

	it("shows Oslo wall-clock time in winter", () => {
		expect(formatOsloDate(Date.parse("2026-01-15T10:15:00Z"), DATE_PATTERNS.time)).toBe("11:15");
	});

	it("rolls over to the Oslo date before UTC midnight", () => {
		expect(formatOsloDate(Date.parse("2026-12-31T23:30:00.250Z"), "yyyy-MM-dd HH:mm:ss.SSS")).toBe(
			"2027-01-01 00:30:00.250",
		);
	});

	it("follows the spring daylight saving switch", () => {
		expect(formatOsloDate(Date.parse("2026-03-29T00:59:00Z"), DATE_PATTERNS.time)).toBe("01:59");
		expect(formatOsloDate(Date.parse("2026-03-29T01:00:00Z"), DATE_PATTERNS.time)).toBe("03:00");
	});
});

describe("formatDay", () => {
	it.each([
		["2026-10-01", "short", "tor 1. okt."],
		["2026-10-15", "dayMonth", "15. oktober"],
		["2026-10-15", "dayMonthYear", "15. oktober 2026"],
		["2026-10-15", "longNoYear", "torsdag 15. oktober"],
		["2026-10-15", "numeric", "15.10.2026"],
		["2026-10-05", "numericNoYear", "05.10"],
		["2026-10-25", "dayMonthYear", "25. oktober 2026"],
		["2026-03-29", "dayMonthYear", "29. mars 2026"],
	] as const)("%s as %s", (date, style, text) => {
		expect(formatDay(date, style)).toBe(text);
	});

	it("rejects a date outside the calendar", () => {
		expect(() => formatDay("2026-02-30")).toThrow();
	});
});

describe("toIsoDay", () => {
	it.each([
		[new Date(2026, 0, 1), "2026-01-01"],
		[new Date(2026, 11, 31, 23, 59), "2026-12-31"],
	])("%s", (day, iso) => {
		expect(toIsoDay(day)).toBe(iso);
	});
});
