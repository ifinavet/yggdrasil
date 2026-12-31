import {
	buildSemesterKey,
	calculateJobListingSales,
	filterSemesterSales,
	filterWindowSales,
	listCountedSales,
	listDatedListingSales,
	listPreviousSemesters,
	listStatsWindow,
	parseSemesterKey,
	type Sale,
	summarizeProductSales,
} from "@workspace/shared/products";
import {
	type CalendarSemester,
	formatSemesterCode,
	formatSemesterLabel,
} from "@workspace/shared/time";
import { describe, expect, it } from "vitest";

const VAR_2027: CalendarSemester = { semester: "vår", year: 2027 };
const HOST_2027: CalendarSemester = { semester: "høst", year: 2027 };

const baseSale: Sale = {
	semester: "vår",
	year: 2027,
	productId: "p1",
	productName: "Produkt A",
	category: "event",
	companyId: "c1",
	companyName: "Bedrift A",
	excluded: false,
	quantity: 1,
	revenueOre: 100,
	guessed: false,
	soldAt: Date.parse("2027-03-01T10:00:00Z"),
};

const buildSale = (overrides: Partial<Sale>): Sale => ({ ...baseSale, ...overrides });

describe("semester helpers", () => {
	it("combines year and semester index into a key", () => {
		expect(buildSemesterKey(VAR_2027)).toBe("2027-0");
		expect(buildSemesterKey(HOST_2027)).toBe("2027-1");
	});

	it("formats full and abbreviated labels", () => {
		expect(formatSemesterLabel(HOST_2027)).toBe("Høst 2027");
		expect(formatSemesterCode(VAR_2027)).toBe("V27");
	});

	it("round trips a key", () => {
		expect(parseSemesterKey(buildSemesterKey(VAR_2027))).toEqual(VAR_2027);
	});

	it("walks backwards across a year boundary", () => {
		expect(listPreviousSemesters(VAR_2027, 3)).toEqual([
			VAR_2027,
			{ semester: "høst", year: 2026 },
			{ semester: "vår", year: 2026 },
		]);
	});

	it("builds a ten semester window ending in the current one, oldest first", () => {
		const window = listStatsWindow(HOST_2027);
		expect(window).toHaveLength(10);
		expect(window[0]).toEqual({ semester: "vår", year: 2023 });
		expect(window.at(-1)).toEqual(HOST_2027);
	});
});

describe("calculateJobListingSales", () => {
	const product = {
		productId: "p1",
		productName: "Stillingsannonse",
		category: "job_listing" as const,
		volumeTiers: [
			{ quantity: 1, totalPriceOre: 300_000 },
			{ quantity: 2, totalPriceOre: 550_000 },
		],
	};
	const listing = {
		...VAR_2027,
		companyId: "c1",
		companyName: "Bedrift",
		excluded: false,
		sponsored: false,
		guessed: false,
	};

	it("groups listings per company and semester, pricing by quantity", () => {
		const sales = calculateJobListingSales(
			[
				{ ...listing, soldAt: 2000 },
				{ ...listing, soldAt: 1000, guessed: true },
				{ ...listing, ...HOST_2027, soldAt: 3000 },
			],
			product,
		);
		expect(sales).toEqual([
			{
				...VAR_2027,
				productId: "p1",
				productName: "Stillingsannonse",
				category: "job_listing",
				companyId: "c1",
				companyName: "Bedrift",
				excluded: false,
				quantity: 2,
				revenueOre: 550_000,
				guessed: true,
				soldAt: 2000,
			},
			{
				...HOST_2027,
				productId: "p1",
				productName: "Stillingsannonse",
				category: "job_listing",
				companyId: "c1",
				companyName: "Bedrift",
				excluded: false,
				quantity: 1,
				revenueOre: 300_000,
				guessed: false,
				soldAt: 3000,
			},
		]);
	});

	it("keeps each listing's own date and the volume price it added", () => {
		const sales = listDatedListingSales(
			[
				{ ...listing, soldAt: 2000 },
				{ ...listing, soldAt: 1000 },
			],
			product,
		);
		expect(
			sales.map(({ soldAt, quantity, revenueOre }) => ({ soldAt, quantity, revenueOre })),
		).toEqual([
			{ soldAt: 1000, quantity: 1, revenueOre: 300_000 },
			{ soldAt: 2000, quantity: 1, revenueOre: 250_000 },
		]);
	});

	it("prices only the listings sold outside a sponsorship", () => {
		const [total] = calculateJobListingSales(
			[
				{ ...listing, soldAt: 1000 },
				{ ...listing, soldAt: 2000, sponsored: true },
			],
			product,
		);
		expect(total).toMatchObject({ quantity: 2, revenueOre: 300_000 });
	});

	it("prices at zero without any volume tiers", () => {
		const sales = calculateJobListingSales([{ ...listing, soldAt: 1 }], {
			...product,
			volumeTiers: [],
		});
		expect(sales[0]?.revenueOre).toBe(0);
	});
});

describe("sale filters", () => {
	const sales = [baseSale, buildSale({ ...HOST_2027, companyId: "c2" }), buildSale({ year: 2020 })];

	it("filters by semester key", () => {
		expect(filterSemesterSales(sales, "2027-1")).toEqual([sales[1]]);
	});

	it("keeps only sales inside the window", () => {
		expect(filterWindowSales(sales, [VAR_2027, HOST_2027])).toEqual([sales[0], sales[1]]);
	});

	it("leaves out sales from excluded companies", () => {
		const excluded = buildSale({ companyId: "c2", excluded: true });
		expect(listCountedSales([baseSale, excluded])).toEqual([baseSale]);
	});
});

describe("summarizeProductSales", () => {
	const window = [VAR_2027, HOST_2027];

	it("counts one product per semester and its share of revenue", () => {
		const summary = summarizeProductSales(
			[
				buildSale({ productId: "p1", quantity: 2, revenueOre: 300 }),
				buildSale({ productId: "p1", ...HOST_2027, revenueOre: 100 }),
				buildSale({ productId: "p2", revenueOre: 600 }),
				buildSale({ productId: "p1", year: 2020, revenueOre: 5000 }),
			],
			window,
			"p1",
		);
		expect(summary).toEqual({
			quantityBySemester: [
				{ semester: VAR_2027, quantity: 2 },
				{ semester: HOST_2027, quantity: 1 },
			],
			quantity: 3,
			revenueOre: 400,
			shareOfRevenue: 40,
		});
	});

	it("has no share without any revenue", () => {
		expect(summarizeProductSales([], window, "p1").shareOfRevenue).toBeNull();
	});
});
