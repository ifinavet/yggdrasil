import { calculateHourSpan, getHourStart, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

describe("getHourStart", () => {
	it("rounds down to the start of the hour", () => {
		expect(getHourStart(Date.UTC(2026, 11, 10, 14, 59, 59, 999))).toBe(Date.UTC(2026, 11, 10, 14));
	});

	it("keeps a timestamp that already starts an hour", () => {
		const hour = Date.UTC(2026, 11, 10, 14);
		expect(getHourStart(hour)).toBe(hour);
	});

	it("keeps both Oslo hours apart when summer time ends", () => {
		const first = Date.UTC(2026, 9, 25, 0, 30);
		expect(getHourStart(first)).toBe(Date.UTC(2026, 9, 25, 0));
		expect(getHourStart(first + HOUR_MS)).toBe(Date.UTC(2026, 9, 25, 1));
	});
});

describe("calculateHourSpan", () => {
	it("returns fractional hours and a negative value for a reversed span", () => {
		expect(calculateHourSpan(0, 90 * MINUTE_MS)).toBe(1.5);
		expect(calculateHourSpan(2 * HOUR_MS, 0)).toBe(-2);
	});
});
