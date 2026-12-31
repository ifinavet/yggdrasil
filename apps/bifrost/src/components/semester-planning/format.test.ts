import { formatStudentRange } from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { formatInitials } from "@workspace/shared/utils";
import { describe, expect, it } from "vitest";
import {
	formatDayList,
	formatMonthLabel,
	formatShortDay,
	formatShortDayTitle,
	formatTimestamp,
} from "./format";

describe("semester days", () => {
	it("writes a day short in a sentence, on its own, and in full without the year", () => {
		expect(formatShortDay("2027-02-09")).toBe("tir 9. feb");
		expect(formatShortDayTitle("2027-02-09")).toBe("Tir 9. feb");
		expect(formatDay("2027-02-09", "longNoYear")).toBe("tirsdag 9. februar");
		expect(formatMonthLabel("2027-02-09")).toBe("Februar");
		expect(formatDayList(["2027-03-02", "2027-03-04"])).toBe("tir 2. mars eller tor 4. mars");
	});

	it("takes initials of first two names", () => {
		expect(formatInitials("Sara Kristiansen")).toBe("SK");
		expect(formatInitials("  Ola  Nordmann Hansen ")).toBe("ON");
		expect(formatInitials("Ada Christoffersen Lindqvist", { lastWord: true })).toBe("AL");
	});
});

describe("formatMoment", () => {
	it("shows a moment in Oslo time, without the full stop after a short month", () => {
		const moment = Date.UTC(2026, 11, 2, 23, 30);
		expect(formatTimestamp(moment, "day")).toBe("3. des");
		expect(formatTimestamp(moment, "dayTime")).toBe("3. des, 00:30");
		expect(formatTimestamp(moment, "longDay")).toBe("3. desember");
		expect(formatTimestamp(moment, "time")).toBe("00:30");
	});
});

describe("numbers", () => {
	it("gives one number when the company gave one", () => {
		expect(formatStudentRange(40, 40)).toBe("40");
		expect(formatStudentRange(30, 40)).toBe("30–40");
	});
});
