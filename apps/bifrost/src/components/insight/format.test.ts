import { describe, expect, it } from "vitest";
import { calculateAxisRange, calculateRatingFloor, formatWholePercent } from "./format";

describe("calculateRatingFloor", () => {
	it("keeps the usual floor of 3 when every average is high", () => {
		expect(calculateRatingFloor([3.4, 4.8, null])).toBe(3);
	});

	it("drops to include averages below 3", () => {
		expect(calculateRatingFloor([2.4, 4])).toBe(2);
		expect(calculateRatingFloor([1, 5])).toBe(1);
	});

	it("falls back to 3 when nothing is measured", () => {
		expect(calculateRatingFloor([null])).toBe(3);
	});
});

describe("calculateAxisRange", () => {
	it("lets a ceiling above 300 keep a 400 percent value in range", () => {
		expect(calculateAxisRange([400, 90], { floor: 0, ceiling: 400 }).max).toBeGreaterThanOrEqual(
			400,
		);
	});
});

describe("formatWholePercent", () => {
	it.each([
		[0, "0 %"],
		[49.4, "49 %"],
		[49.5, "50 %"],
		[133.3, "133 %"],
	])("rounds %d to %s", (value, expected) => {
		expect(formatWholePercent(value)).toBe(expected);
	});
});
