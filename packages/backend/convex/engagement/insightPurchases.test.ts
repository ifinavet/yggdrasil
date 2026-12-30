import {
	calculateTopCompanyShare,
	countReturnsByFirstProduct,
	type FirstPurchase,
	getFirstPurchase,
	getWeekdayBucket,
	WEEKDAY_LABELS,
} from "@workspace/shared/insight";
import { describe, expect, it } from "vitest";

const parseTime = Date.parse;
const unfinished = { semester: "høst", year: 2026 } as const;
const buildPurchase = (product: string, day: string) => ({
	product,
	soldAt: parseTime(`${day}T16:00Z`),
});

describe("first purchase", () => {
	const findFirstPurchase = (first: string, ...later: string[]) =>
		getFirstPurchase(
			[...later.map((day) => buildPurchase("Annonse", day)), buildPurchase("Bedpres", first)],
			{ unfinished, knownSince: undefined },
		);

	it("counts a return in either of the next two semesters", () => {
		expect(findFirstPurchase("2025-03-10", "2025-10-10")?.returned).toBe(true);
		expect(findFirstPurchase("2025-03-10", "2026-03-10")?.returned).toBe(true);
	});

	it.each([
		["more than a year later, at the end of the second semester", "2025-01-16", "2026-06-01", true],
		["a month later, in the same semester", "2025-02-01", "2025-03-01", false],
	])("goes by semester for a purchase %s", (_name, first, later, returned) => {
		expect(findFirstPurchase(first, later)?.returned).toBe(returned);
	});

	it("does not count more purchases the same semester or after the next two semesters", () => {
		expect(findFirstPurchase("2024-03-10", "2024-04-10")?.returned).toBe(false);
		expect(findFirstPurchase("2024-03-10", "2025-10-10")?.returned).toBe(false);
	});

	it("waits until both following semesters are over", () => {
		expect(findFirstPurchase("2025-10-10", "2026-03-10")).toEqual({
			code: "H25",
			product: "Bedpres",
			returned: null,
		});
	});

	it("leaves out companies known from before their first priced purchase", () => {
		const purchases = [buildPurchase("Bedpres", "2025-03-10")];
		expect(
			getFirstPurchase(purchases, { unfinished, knownSince: parseTime("2023-03-10T16:00Z") }),
		).toBeNull();
		expect(getFirstPurchase([], { unfinished, knownSince: undefined })).toBeNull();
	});
});

describe("returns by first product", () => {
	const buildFirstPurchase = (product: string, code: string, returned: boolean | null) => ({
		firstPurchase: { product, code, returned } satisfies FirstPurchase,
	});
	const companies = [
		buildFirstPurchase("Annonse", "V24", false),
		buildFirstPurchase("Annonse", "H24", true),
		buildFirstPurchase("Bedpres", "V24", true),
		buildFirstPurchase("Bedpres", "V26", null),
		{ firstPurchase: null },
	];

	it("lists the product with the highest share first and skips companies whose next two semesters are not over", () => {
		expect(countReturnsByFirstProduct(companies, null)).toEqual([
			{ product: "Bedpres", companies: 1, returned: 1 },
			{ product: "Annonse", companies: 2, returned: 1 },
		]);
	});

	it("only counts first purchases in the chosen semester", () => {
		expect(countReturnsByFirstProduct(companies, "H24")).toEqual([
			{ product: "Annonse", companies: 1, returned: 1 },
		]);
	});
});

describe("top company share", () => {
	const buildSales = (code: string, ore: number) => ({ sales: [{ code, ore, listings: 0 }] });

	it("divides the five largest by all revenue in the semester", () => {
		const companies = [10, 20, 30, 40, 50, 50, 0].map((ore) => buildSales("V26", ore));
		expect(calculateTopCompanyShare([...companies, buildSales("H25", 900)], "V26")).toEqual({
			share: 190 / 200,
			topOre: 190,
			paying: 6,
		});
	});

	it("has no share without revenue", () => {
		expect(calculateTopCompanyShare([buildSales("V26", 0)], "V26").share).toBeNull();
	});
});

describe("weekday", () => {
	it("uses the day in Oslo", () => {
		const label = (time: string) => WEEKDAY_LABELS[getWeekdayBucket({ start: parseTime(time) })];
		expect(label("2026-10-19T22:30:00Z")).toBe("Tirsdag");
		expect(label("2026-10-18T12:00:00Z")).toBe("Søndag");
	});
});
