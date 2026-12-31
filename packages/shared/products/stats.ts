import { EVENT_SEMESTER_LABELS, EVENT_SEMESTERS, type EventSemester } from "../time/event-semester";
import type { ProductCategory } from "./categories";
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

export function buildSemesterKey({ semester, year }: SemesterRef): string {
	return `${year}-${EVENT_SEMESTERS.indexOf(semester)}`;
}

export function formatSemesterLabel({ semester, year }: SemesterRef): string {
	return `${EVENT_SEMESTER_LABELS[semester]} ${year}`;
}

export function formatSemesterAbbreviation({ semester, year }: SemesterRef): string {
	return `${EVENT_SEMESTER_LABELS[semester].charAt(0)}${String(year).slice(-2)}`;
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
	const soldCounts = new Map<string, number>();
	return [...listings]
		.sort((a, b) => a.soldAt - b.soldAt)
		.map((listing) => {
			const key = `${listing.companyId}:${buildSemesterKey(listing)}`;
			const sold = soldCounts.get(key) ?? 0;
			soldCounts.set(key, sold + 1);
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

export function filterSemesterSales(sales: readonly Sale[], key: string): Sale[] {
	return sales.filter((sale) => buildSemesterKey(sale) === key);
}

export function filterWindowSales(sales: readonly Sale[], window: readonly SemesterRef[]): Sale[] {
	const keys = new Set(window.map(buildSemesterKey));
	return sales.filter((sale) => keys.has(buildSemesterKey(sale)));
}

const sumRevenue = (sales: readonly Sale[]) =>
	sales.reduce((sum, sale) => sum + sale.revenueOre, 0);
const sumQuantity = (sales: readonly Sale[]) => sales.reduce((sum, sale) => sum + sale.quantity, 0);

export const TOP_COMPANIES = 5;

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
