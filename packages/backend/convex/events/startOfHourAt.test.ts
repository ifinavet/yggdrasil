import { HOUR_MS, hourStart, hoursBetween, MINUTE_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

describe("hourStart", () => {
	it("rounds down to the start of the hour", () => {
		expect(hourStart(Date.UTC(2026, 11, 10, 14, 59, 59, 999))).toBe(Date.UTC(2026, 11, 10, 14));
	});

	it("keeps a timestamp that already starts an hour", () => {
		const hour = Date.UTC(2026, 11, 10, 14);
		expect(hourStart(hour)).toBe(hour);
	});

	it("keeps both Oslo hours apart when summer time ends", () => {
		const first = Date.UTC(2026, 9, 25, 0, 30);
		expect(hourStart(first)).toBe(Date.UTC(2026, 9, 25, 0));
		expect(hourStart(first + HOUR_MS)).toBe(Date.UTC(2026, 9, 25, 1));
	});
});

describe("hoursBetween", () => {
	it("returns fractional hours and a negative value for a reversed span", () => {
		expect(hoursBetween(0, 90 * MINUTE_MS)).toBe(1.5);
		expect(hoursBetween(2 * HOUR_MS, 0)).toBe(-2);
	});
});
