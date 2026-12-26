import { describe, expect, it } from "vitest";
import { axisRange, ratingFloor, wholePercent } from "./format";

describe("ratingFloor", () => {
	it("keeps the usual floor of 3 when every average is high", () => {
		expect(ratingFloor([3.4, 4.8, null])).toBe(3);
	});

	it("drops to include averages below 3", () => {
		expect(ratingFloor([2.4, 4])).toBe(2);
		expect(ratingFloor([1, 5])).toBe(1);
	});

	it("falls back to 3 when nothing is measured", () => {
		expect(ratingFloor([null])).toBe(3);
	});
});

describe("axisRange", () => {
	it("lets a ceiling above 300 keep a 400 percent value in range", () => {
		expect(axisRange([400, 90], { floor: 0, ceiling: 400 }).max).toBeGreaterThanOrEqual(400);
	});
});

describe("wholePercent", () => {
	it.each([
		[0, "0 %"],
		[49.4, "49 %"],
		[49.5, "50 %"],
		[133.3, "133 %"],
	])("rounds %d to %s", (value, expected) => {
		expect(wholePercent(value)).toBe(expected);
	});
});
