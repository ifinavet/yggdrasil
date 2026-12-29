import { describe, expect, it } from "vitest";
import { buildTintColor } from "./chart-colors";

describe("chart colors", () => {
	it("mixes a color towards transparent", () => {
		expect(buildTintColor("red", 42.4)).toBe("color-mix(in oklch, red 42%, transparent)");
	});
});
