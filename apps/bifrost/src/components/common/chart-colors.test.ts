import { describe, expect, it } from "vitest";
import { buildProductColors, buildTintColor, PRODUCT_COLORS } from "./chart-colors";

describe("chart colors", () => {
	it("mixes a color towards transparent", () => {
		expect(buildTintColor("red", 42.4)).toBe("color-mix(in oklch, red 42%, transparent)");
	});

	it("gives each product one color in alphabetical order", () => {
		const colors = buildProductColors(["Ås", "Bedpres", "Annonse", "Bedpres"]);
		expect([...colors]).toEqual([
			["Annonse", PRODUCT_COLORS[0]],
			["Bedpres", PRODUCT_COLORS[1]],
			["Ås", PRODUCT_COLORS[2]],
		]);
	});

	it("keeps the product colors when former products are added", () => {
		const colors = buildProductColors(["Bedpres", "Årsavtale"], ["Annonse", "Bedpres"]);
		expect([...colors]).toEqual([
			["Bedpres", PRODUCT_COLORS[0]],
			["Årsavtale", PRODUCT_COLORS[1]],
			["Annonse", PRODUCT_COLORS[2]],
		]);
	});

	it("starts over when there are more products than colors", () => {
		const names = PRODUCT_COLORS.map((_, index) => `Produkt ${index}`);
		const colors = buildProductColors([...names, "Årsavtale"]);
		expect(colors.get("Årsavtale")).toBe(PRODUCT_COLORS[0]);
	});
});
