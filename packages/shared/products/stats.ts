import { EVENT_SEMESTER_LABELS, EVENT_SEMESTERS, type EventSemester } from "../time/event-semester";
import { PRODUCT_CATEGORIES, type ProductCategory } from "./categories";
import { calculateTierTotalOre, type VolumeTier } from "./money";

export type SemesterRef = { semester: EventSemester; year: number };

export type Sale = SemesterRef & {
	productId: string;
	productName: string;
	category: ProductCategory;
	companyId: string;
	companyName: string;
	excluded: boolean;
	quantity: number;
	revenueOre: number;
	guessed: boolean;
	soldAt: number;
	listingType?: string;
	isArchived?: boolean;
};

export const STATS_WINDOW_SIZE = 10;
export const ROLLING_AVERAGE_SIZE = 4;
export const LAPSED_AFTER_SEMESTERS = 2;

export function buildSemesterKey({ semester, year }: SemesterRef): string {
	return `${year}-${EVENT_SEMESTERS.indexOf(semester)}`;
}

export function formatSemesterLabel({ semester, year }: SemesterRef): string {
	return `${EVENT_SEMESTER_LABELS[semester]} ${year}`;
}

function formatTwoDigitYear(year: number): string {
	return String(year).slice(-2);
}

export function formatSemesterAbbreviation({ semester, year }: SemesterRef): string {
	return `${EVENT_SEMESTER_LABELS[semester].charAt(0)}${formatTwoDigitYear(year)}`;
}

export function formatCompactSemesterLabel({ semester, year }: SemesterRef): string {
	return `${EVENT_SEMESTER_LABELS[semester]} ${formatTwoDigitYear(year)}`;
}

export function parseSemesterKey(key: string): SemesterRef {
	const [year, index] = key.split("-").map(Number);
	return { semester: EVENT_SEMESTERS[index as number] as EventSemester, year: year as number };
}

export function listPreviousSemesters(from: SemesterRef, count: number): SemesterRef[] {
	const semesters: SemesterRef[] = [];
	let current = from;
	for (let index = 0; index < count; index++) {
		semesters.push(current);
		current =
			current.semester === "høst"
				? { semester: "vår", year: current.year }
				: { semester: "høst", year: current.year - 1 };
	}
	return semesters;
}

export function listStatsWindow(current: SemesterRef): SemesterRef[] {
	return listPreviousSemesters(current, STATS_WINDOW_SIZE).reverse();
}

export function getLastYearSemester({ semester, year }: SemesterRef): SemesterRef {
	return { semester, year: year - 1 };
}

export type SoldListing = SemesterRef & {
	companyId: string;
	companyName: string;
	excluded: boolean;
	sponsored: boolean;
	soldAt: number;
	guessed: boolean;
	listingType?: string;
};

type ListingProduct = {
	productId: string;
	productName: string;
	category: ProductCategory;
	volumeTiers: readonly VolumeTier[];
};

export function listDatedListingSales(
	listings: readonly SoldListing[],
	product: ListingProduct,
): Sale[] {
	const soldBefore = new Map<string, number>();
	return [...listings]
		.sort((a, b) => a.soldAt - b.soldAt)
		.map((listing) => {
			const key = `${listing.companyId}:${buildSemesterKey(listing)}`;
			const sold = soldBefore.get(key) ?? 0;
			soldBefore.set(key, sold + 1);
			return {
				semester: listing.semester,
				year: listing.year,
				productId: product.productId,
				productName: product.productName,
				category: product.category,
				companyId: listing.companyId,
				companyName: listing.companyName,
				excluded: listing.excluded,
				quantity: 1,
				revenueOre: listing.sponsored
					? 0
					: calculateTierTotalOre(product.volumeTiers, sold + 1) -
						calculateTierTotalOre(product.volumeTiers, sold),
				guessed: listing.guessed,
				soldAt: listing.soldAt,
				listingType: listing.listingType,
			};
		});
}

export function calculateJobListingSales(
	listings: readonly SoldListing[],
	product: ListingProduct,
): Sale[] {
	const companySemesterSales = new Map<string, Sale>();
	for (const sale of listDatedListingSales(listings, product)) {
		const key = `${sale.companyId}:${buildSemesterKey(sale)}`;
		const total = companySemesterSales.get(key);
		if (!total) {
			companySemesterSales.set(key, { ...sale, listingType: undefined });
			continue;
		}
		total.quantity += 1;
		total.revenueOre += sale.revenueOre;
		total.soldAt = sale.soldAt;
		total.guessed ||= sale.guessed;
	}
	return [...companySemesterSales.values()];
}

export function listCountedSales(sales: readonly Sale[]): Sale[] {
	return sales.filter((sale) => !sale.excluded);
}

export function filterSemesterSales(sales: readonly Sale[], key: string | null): Sale[] {
	return key === null ? [...sales] : sales.filter((sale) => buildSemesterKey(sale) === key);
}

export function filterWindowSales(sales: readonly Sale[], window: readonly SemesterRef[]): Sale[] {
	const keys = new Set(window.map(buildSemesterKey));
	return sales.filter((sale) => keys.has(buildSemesterKey(sale)));
}

export function isJobListingSale(sale: Pick<Sale, "category">): boolean {
	return sale.category === "job_listing";
}

const sumRevenue = (sales: readonly Sale[]) =>
	sales.reduce((sum, sale) => sum + sale.revenueOre, 0);
const sumQuantity = (sales: readonly Sale[]) => sales.reduce((sum, sale) => sum + sale.quantity, 0);

function collectPayingCompanyIds(sales: readonly Sale[]): Set<string> {
	return new Set(sales.filter((sale) => sale.revenueOre > 0).map((sale) => sale.companyId));
}

export type SalesTotals = {
	revenueOre: number;
	eventsSold: number;
	guessedEvents: number;
	averagePresentationPriceOre: number | null;
	payingCompanies: number;
	jobListings: number;
	jobListingRevenueOre: number;
	averageJobListingPriceOre: number | null;
};

const calculateAverage = (total: number, count: number) => (count === 0 ? null : total / count);

export function calculateSalesTotals(sales: readonly Sale[]): SalesTotals {
	const events = sales.filter((sale) => !isJobListingSale(sale));
	const listings = sales.filter(isJobListingSale);
	const pricedPresentations = events.filter(
		(sale) => sale.category === "event" && sale.revenueOre > 0,
	);
	const jobListings = sumQuantity(listings);
	const jobListingRevenueOre = sumRevenue(listings);
	return {
		revenueOre: sumRevenue(sales),
		eventsSold: sumQuantity(events),
		guessedEvents: sumQuantity(events.filter((sale) => sale.guessed)),
		averagePresentationPriceOre: calculateAverage(
			sumRevenue(pricedPresentations),
			sumQuantity(pricedPresentations),
		),
		payingCompanies: collectPayingCompanyIds(sales).size,
		jobListings,
		jobListingRevenueOre,
		averageJobListingPriceOre: calculateAverage(jobListingRevenueOre, jobListings),
	};
}

export function calculatePercentChange(current: number, previous: number | null): number | null {
	if (!previous) return null;
	return ((current - previous) / previous) * 100;
}

export type SalesOverview = {
	totals: SalesTotals;
	previous: SalesTotals | null;
	comparedWith: SemesterRef | null;
	returningCompanies: number;
};

function findFirstPurchaseKeys(sales: readonly Sale[]): Map<string, string> {
	const first = new Map<string, string>();
	for (const sale of sales) {
		if (sale.revenueOre <= 0) continue;
		const key = buildSemesterKey(sale);
		const earliestKey = first.get(sale.companyId);
		if (earliestKey === undefined || key < earliestKey) first.set(sale.companyId, key);
	}
	return first;
}

function collectPurchaseSemesters(sales: readonly Sale[]): Map<string, Set<string>> {
	const semesters = new Map<string, Set<string>>();
	for (const sale of sales) {
		if (sale.revenueOre <= 0) continue;
		const keys = semesters.get(sale.companyId) ?? new Set<string>();
		keys.add(buildSemesterKey(sale));
		semesters.set(sale.companyId, keys);
	}
	return semesters;
}

function countReturningCompanies(sales: readonly Sale[], key: string): number {
	const first = findFirstPurchaseKeys(sales);
	return [...collectPayingCompanyIds(filterSemesterSales(sales, key))].filter(
		(companyId) => (first.get(companyId) as string) < key,
	).length;
}

export function buildSalesOverview(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
	selectedKey: string | null,
): SalesOverview {
	if (selectedKey === null) {
		const windowSales = filterWindowSales(sales, window);
		return {
			totals: calculateSalesTotals(windowSales),
			previous: null,
			comparedWith: null,
			returningCompanies: [...collectPurchaseSemesters(windowSales).values()].filter(
				(keys) => keys.size > 1,
			).length,
		};
	}

	const selected = parseSemesterKey(selectedKey);
	const lastYear = getLastYearSemester(selected);
	const lastYearSales = filterSemesterSales(sales, buildSemesterKey(lastYear));
	const hasComparison = lastYearSales.length > 0;

	return {
		totals: calculateSalesTotals(filterSemesterSales(sales, selectedKey)),
		previous: hasComparison ? calculateSalesTotals(lastYearSales) : null,
		comparedWith: hasComparison ? lastYear : null,
		returningCompanies: countReturningCompanies(sales, selectedKey),
	};
}

export type SemesterRevenue = SemesterRef & {
	key: string;
	label: string;
	revenueOre: number;
	bySeries: Record<ProductCategory, number>;
	rollingAverageOre: number | null;
};

export function calculateSemesterRevenue(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
): SemesterRevenue[] {
	const rows = window.map((semester) => {
		const semesterSales = filterSemesterSales(sales, buildSemesterKey(semester));
		const seriesRevenue = Object.fromEntries(
			PRODUCT_CATEGORIES.map((series) => [
				series,
				sumRevenue(semesterSales.filter((sale) => sale.category === series)),
			]),
		) as Record<ProductCategory, number>;
		return {
			...semester,
			key: buildSemesterKey(semester),
			label: formatSemesterLabel(semester),
			revenueOre: sumRevenue(semesterSales),
			bySeries: seriesRevenue,
			rollingAverageOre: null as number | null,
		};
	});
	return rows.map((row, index) => {
		if (index < ROLLING_AVERAGE_SIZE - 1) return row;
		const recent = rows.slice(index - ROLLING_AVERAGE_SIZE + 1, index + 1);
		const total = recent.reduce((sum, item) => sum + item.revenueOre, 0);
		return { ...row, rollingAverageOre: total / ROLLING_AVERAGE_SIZE };
	});
}

export type ProductMixRow = {
	productId: string;
	productName: string;
	category: ProductCategory;
	quantity: number;
	revenueOre: number;
};

export function calculateProductMix(sales: readonly Sale[]): ProductMixRow[] {
	const rows = new Map<string, ProductMixRow>();
	for (const sale of sales) {
		const row = rows.get(sale.productId) ?? {
			productId: sale.productId,
			productName: sale.productName,
			category: sale.category,
			quantity: 0,
			revenueOre: 0,
		};
		row.quantity += sale.quantity;
		row.revenueOre += sale.revenueOre;
		rows.set(sale.productId, row);
	}
	return [...rows.values()].sort(
		(a, b) => b.revenueOre - a.revenueOre || a.productName.localeCompare(b.productName, "nb"),
	);
}

export type CompanyActivity = SemesterRef & {
	key: string;
	returning: number;
	new: number;
};

export function buildCompanyActivity(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
): CompanyActivity[] {
	const first = findFirstPurchaseKeys(sales);
	return window.map((semester) => {
		const key = buildSemesterKey(semester);
		const paying = [...collectPayingCompanyIds(filterSemesterSales(sales, key))];
		const fresh = paying.filter((companyId) => first.get(companyId) === key).length;
		return { ...semester, key, returning: paying.length - fresh, new: fresh };
	});
}

export const TOP_COMPANIES = 5;

export type SemesterRevenueSources = SemesterRef & {
	key: string;
	newOre: number;
	returningOre: number;
	topOre: number;
	totalOre: number;
};

export function calculateRevenueSources(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
): SemesterRevenueSources[] {
	const first = findFirstPurchaseKeys(sales);
	return window.map((semester) => {
		const key = buildSemesterKey(semester);
		const companyRevenues = new Map<string, number>();
		let newOre = 0;
		for (const sale of filterSemesterSales(sales, key)) {
			companyRevenues.set(
				sale.companyId,
				(companyRevenues.get(sale.companyId) ?? 0) + sale.revenueOre,
			);
			if (first.get(sale.companyId) === key) newOre += sale.revenueOre;
		}
		const amounts = [...companyRevenues.values()].sort((a, b) => b - a);
		const totalOre = amounts.reduce((sum, amount) => sum + amount, 0);
		const topOre = amounts.slice(0, TOP_COMPANIES).reduce((sum, amount) => sum + amount, 0);
		return { ...semester, key, newOre, returningOre: totalOre - newOre, topOre, totalOre };
	});
}

export type CompanyHistory = {
	companyId: string;
	companyName: string;
	excluded: boolean;
	revenueBySemester: Record<string, number>;
	activeSemesters: number;
	totalOre: number;
	lastPurchase: SemesterRef;
	customerSince: SemesterRef;
};

export function buildCompanyHistories(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
): CompanyHistory[] {
	const first = findFirstPurchaseKeys(sales);
	const paidWindowSales = filterWindowSales(sales, window).filter((sale) => sale.revenueOre > 0);
	const histories = new Map<string, CompanyHistory>();
	for (const sale of paidWindowSales) {
		const history = histories.get(sale.companyId) ?? {
			companyId: sale.companyId,
			companyName: sale.companyName,
			excluded: sale.excluded,
			revenueBySemester: Object.fromEntries(
				window.map((semester) => [buildSemesterKey(semester), 0]),
			),
			activeSemesters: 0,
			totalOre: 0,
			lastPurchase: { semester: sale.semester, year: sale.year },
			customerSince: parseSemesterKey(first.get(sale.companyId) as string),
		};
		const key = buildSemesterKey(sale);
		history.revenueBySemester[key] = (history.revenueBySemester[key] as number) + sale.revenueOre;
		history.totalOre += sale.revenueOre;
		histories.set(sale.companyId, history);
	}
	for (const history of histories.values()) {
		const active = window.filter(
			(semester) => (history.revenueBySemester[buildSemesterKey(semester)] as number) > 0,
		);
		history.activeSemesters = active.length;
		history.lastPurchase = active.at(-1) as SemesterRef;
	}
	return [...histories.values()].sort(
		(a, b) => b.totalOre - a.totalOre || a.companyName.localeCompare(b.companyName, "nb"),
	);
}

export function listLapsedCompanies(
	histories: readonly CompanyHistory[],
	window: readonly SemesterRef[],
): CompanyHistory[] {
	const recentKeys = new Set(window.slice(-(LAPSED_AFTER_SEMESTERS + 1)).map(buildSemesterKey));
	return histories.filter((history) => !recentKeys.has(buildSemesterKey(history.lastPurchase)));
}

export type ProductSalesSummary = {
	quantityBySemester: { semester: SemesterRef; quantity: number }[];
	quantity: number;
	revenueOre: number;
	shareOfRevenue: number | null;
};

export function summarizeProductSales(
	sales: readonly Sale[],
	window: readonly SemesterRef[],
	productId: string,
): ProductSalesSummary {
	const windowSales = filterWindowSales(sales, window);
	const productSales = windowSales.filter((sale) => sale.productId === productId);
	const revenueOre = sumRevenue(productSales);
	const totalRevenue = sumRevenue(windowSales);
	return {
		quantityBySemester: window.map((semester) => ({
			semester,
			quantity: sumQuantity(filterSemesterSales(productSales, buildSemesterKey(semester))),
		})),
		quantity: sumQuantity(productSales),
		revenueOre,
		shareOfRevenue: totalRevenue === 0 ? null : (revenueOre / totalRevenue) * 100,
	};
}
