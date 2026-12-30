import {
	buildCompanyActivity,
	buildCompanyHistories,
	buildSalesOverview,
	buildSemesterKey,
	calculateJobListingSales,
	calculatePercentChange,
	calculateProductMix,
	calculateRevenueSources,
	calculateSalesTotals,
	calculateSemesterRevenue,
	filterSemesterSales,
	filterWindowSales,
	formatCompactSemesterLabel,
	formatSemesterAbbreviation,
	formatSemesterLabel,
	getLastYearSemester,
	isJobListingSale,
	listCountedSales,
	listDatedListingSales,
	listLapsedCompanies,
	listPreviousSemesters,
	listStatsWindow,
	parseSemesterKey,
	type Sale,
	type SemesterRef,
	summarizeProductSales,
} from "@workspace/shared/products";
import { describe, expect, it } from "vitest";

const VAR_2027: SemesterRef = { semester: "vår", year: 2027 };
const HOST_2027: SemesterRef = { semester: "høst", year: 2027 };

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

	it("formats full, abbreviated and compact labels", () => {
		expect(formatSemesterLabel(HOST_2027)).toBe("Høst 2027");
		expect(formatSemesterAbbreviation(VAR_2027)).toBe("V27");
		expect(formatCompactSemesterLabel(HOST_2027)).toBe("Høst 27");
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

	it("finds the same semester last year", () => {
		expect(getLastYearSemester(HOST_2027)).toEqual({ semester: "høst", year: 2026 });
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

	it("returns everything for a null semester key", () => {
		expect(filterSemesterSales(sales, null)).toEqual(sales);
	});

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

	it("recognises job listing sales", () => {
		expect(isJobListingSale({ category: "job_listing" })).toBe(true);
		expect(isJobListingSale({ category: "event" })).toBe(false);
	});
});

describe("calculateSalesTotals", () => {
	it("splits events from job listings", () => {
		const totals = calculateSalesTotals([
			buildSale({ revenueOre: 2000 }),
			buildSale({ revenueOre: 4000, companyId: "c2", guessed: true }),
			buildSale({ category: "external_event", revenueOre: 1000, companyId: "c3" }),
			buildSale({ category: "other", revenueOre: 0, companyId: "c4" }),
			buildSale({ category: "job_listing", quantity: 3, revenueOre: 900 }),
		]);
		expect(totals).toEqual({
			revenueOre: 7900,
			eventsSold: 4,
			guessedEvents: 1,
			averagePresentationPriceOre: 3000,
			payingCompanies: 3,
			jobListings: 3,
			jobListingRevenueOre: 900,
			averageJobListingPriceOre: 300,
		});
	});

	it("has no averages without priced sales", () => {
		const totals = calculateSalesTotals([buildSale({ revenueOre: 0 })]);
		expect(totals.averagePresentationPriceOre).toBeNull();
		expect(totals.averageJobListingPriceOre).toBeNull();
		expect(totals.payingCompanies).toBe(0);
	});
});

describe("calculatePercentChange", () => {
	it("computes the relative change", () => {
		expect(calculatePercentChange(150, 100)).toBe(50);
		expect(calculatePercentChange(50, 100)).toBe(-50);
	});

	it("has no change without a previous value", () => {
		expect(calculatePercentChange(100, null)).toBeNull();
		expect(calculatePercentChange(100, 0)).toBeNull();
	});
});

describe("buildSalesOverview", () => {
	const window = [{ semester: "høst", year: 2026 } as const, VAR_2027, HOST_2027];

	it("sums the whole window and counts companies buying in several semesters", () => {
		const sales = [
			buildSale({ semester: "høst", year: 2026 }),
			buildSale({}),
			buildSale({ companyId: "c2" }),
			buildSale({ year: 2020, companyId: "c2" }),
		];
		const overview = buildSalesOverview(sales, window, null);
		expect(overview.totals.revenueOre).toBe(300);
		expect(overview.previous).toBeNull();
		expect(overview.comparedWith).toBeNull();
		expect(overview.returningCompanies).toBe(1);
	});

	it("compares a finished semester with the whole same semester last year", () => {
		const sales = [
			buildSale({ revenueOre: 300 }),
			buildSale({ year: 2026, revenueOre: 100, soldAt: Date.parse("2026-06-01T00:00:00Z") }),
			buildSale({ companyId: "c2", revenueOre: 50 }),
		];
		const overview = buildSalesOverview(sales, window, "2027-0");
		expect(overview.totals.revenueOre).toBe(350);
		expect(overview.previous?.revenueOre).toBe(100);
		expect(overview.comparedWith).toEqual({ semester: "vår", year: 2026 });
		expect(overview.returningCompanies).toBe(1);
	});

	it("compares the running semester with the whole same semester last year", () => {
		const sales = [
			buildSale({ ...HOST_2027, revenueOre: 300 }),
			buildSale({ semester: "høst", year: 2026, soldAt: Date.parse("2026-09-01T00:00:00Z") }),
			buildSale({
				semester: "høst",
				year: 2026,
				revenueOre: 900,
				soldAt: Date.parse("2026-11-01T00:00:00Z"),
			}),
		];
		const overview = buildSalesOverview(sales, window, "2027-1");
		expect(overview.previous?.revenueOre).toBe(1000);
	});

	it("has no comparison when last year sold nothing", () => {
		const overview = buildSalesOverview([buildSale(HOST_2027)], window, "2027-1");
		expect(overview.previous).toBeNull();
		expect(overview.comparedWith).toBeNull();
		expect(overview.returningCompanies).toBe(0);
	});
});

describe("calculateSemesterRevenue", () => {
	it("splits revenue by series with a four semester rolling average", () => {
		const window = listStatsWindow(HOST_2027).slice(-5);
		const sales = window.map((semester, index) =>
			buildSale({ ...semester, revenueOre: (index + 1) * 100 }),
		);
		sales.push(buildSale({ ...HOST_2027, category: "job_listing", revenueOre: 500 }));
		const rows = calculateSemesterRevenue(sales, window);
		expect(rows.map((row) => row.rollingAverageOre)).toEqual([null, null, null, 250, 475]);
		expect(rows.at(-1)).toMatchObject({
			key: "2027-1",
			label: "Høst 2027",
			revenueOre: 1000,
			bySeries: { event: 500, external_event: 0, job_listing: 500, other: 0 },
		});
	});
});

describe("calculateProductMix", () => {
	it("sums per product, sorted by revenue then name", () => {
		const rows = calculateProductMix([
			buildSale({ productId: "p1", productName: "B", revenueOre: 100 }),
			buildSale({ productId: "p2", productName: "A", revenueOre: 100 }),
			buildSale({ productId: "p3", productName: "C", revenueOre: 150 }),
			buildSale({ productId: "p3", productName: "C", revenueOre: 150 }),
		]);
		expect(rows.map((row) => [row.productName, row.quantity, row.revenueOre])).toEqual([
			["C", 2, 300],
			["A", 1, 100],
			["B", 1, 100],
		]);
	});
});

describe("buildCompanyActivity", () => {
	it("splits paying companies into new and returning per semester", () => {
		const sales = [
			buildSale({ companyId: "c1", year: 2026 }),
			buildSale({ companyId: "c1" }),
			buildSale({ companyId: "c2" }),
			buildSale({ companyId: "c3", revenueOre: 0 }),
		];
		expect(buildCompanyActivity(sales, [{ semester: "vår", year: 2026 }, VAR_2027])).toEqual([
			{ semester: "vår", year: 2026, key: "2026-0", returning: 0, new: 1 },
			{ ...VAR_2027, key: "2027-0", returning: 1, new: 1 },
		]);
	});
});

describe("calculateRevenueSources", () => {
	it("splits revenue into new and returning and sums the top companies", () => {
		const sales = [
			buildSale({ companyId: "c1", year: 2026, revenueOre: 500 }),
			buildSale({ companyId: "c1", revenueOre: 700 }),
			...["c2", "c3", "c4", "c5", "c6"].map((companyId, index) =>
				buildSale({ companyId, revenueOre: 100 * (index + 1) }),
			),
		];
		expect(calculateRevenueSources(sales, [{ semester: "vår", year: 2026 }, VAR_2027])).toEqual([
			{
				semester: "vår",
				year: 2026,
				key: "2026-0",
				newOre: 500,
				returningOre: 0,
				topOre: 500,
				totalOre: 500,
			},
			{
				...VAR_2027,
				key: "2027-0",
				newOre: 1500,
				returningOre: 700,
				topOre: 2100,
				totalOre: 2200,
			},
		]);
	});

	it("reports zero for a semester without sales", () => {
		expect(calculateRevenueSources([], [VAR_2027])).toEqual([
			{ ...VAR_2027, key: "2027-0", newOre: 0, returningOre: 0, topOre: 0, totalOre: 0 },
		]);
	});
});

describe("buildCompanyHistories", () => {
	const window = [{ semester: "høst", year: 2026 } as const, VAR_2027, HOST_2027];

	it("builds per company revenue, activity and first purchase", () => {
		const histories = buildCompanyHistories(
			[
				buildSale({ companyId: "c1", companyName: "Bedrift A", year: 2020, revenueOre: 999 }),
				buildSale({ companyId: "c1", companyName: "Bedrift A", revenueOre: 100 }),
				buildSale({ companyId: "c1", companyName: "Bedrift A", ...HOST_2027, revenueOre: 200 }),
				buildSale({ companyId: "c2", companyName: "Bedrift B", revenueOre: 300 }),
				buildSale({ companyId: "c3", companyName: "Bedrift C", revenueOre: 300 }),
				buildSale({ companyId: "c4", companyName: "Bedrift D", revenueOre: 0 }),
			],
			window,
		);
		expect(histories.map((history) => history.companyName)).toEqual([
			"Bedrift A",
			"Bedrift B",
			"Bedrift C",
		]);
		expect(histories[0]).toEqual({
			companyId: "c1",
			companyName: "Bedrift A",
			excluded: false,
			revenueBySemester: { "2026-1": 0, "2027-0": 100, "2027-1": 200 },
			activeSemesters: 2,
			totalOre: 300,
			lastPurchase: HOST_2027,
			customerSince: { semester: "vår", year: 2020 },
		});
	});

	it("keeps excluded companies and marks them", () => {
		const histories = buildCompanyHistories(
			[buildSale({ companyId: "c2", excluded: true })],
			window,
		);
		expect(histories).toEqual([expect.objectContaining({ companyId: "c2", excluded: true })]);
	});

	it("flags companies that have not bought in the last two semesters", () => {
		const longWindow = listStatsWindow(HOST_2027);
		const histories = buildCompanyHistories(
			[
				buildSale({ companyId: "c1", semester: "vår", year: 2026 }),
				buildSale({ companyId: "c2", semester: "høst", year: 2026 }),
			],
			longWindow,
		);
		expect(listLapsedCompanies(histories, longWindow).map((history) => history.companyId)).toEqual([
			"c1",
		]);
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
