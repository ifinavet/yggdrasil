import { TOP_COMPANIES } from "../products/stats";
import { sum } from "../utils/list";
import { computeMedian, ratio } from "./calculations";
import type { InsightCompany } from "./companies";
import {
	type InsightSemester,
	insightSemester,
	nextSemester,
	sameSemester,
	semesterCode,
	semesterOrder,
} from "./semesters";

export type CompanyOffer = {
	status: "pending" | "accepted" | "new_date_requested" | "declined" | "superseded";
	sentAt: number;
	respondedAt?: number;
};

export function summarizeCompanyOffers(offers: readonly CompanyOffer[]) {
	const count = (status: CompanyOffer["status"]) =>
		offers.filter((offer) => offer.status === status).length;
	return {
		accepted: count("accepted"),
		newDate: count("new_date_requested"),
		declined: count("declined"),
		pending: count("pending"),
		medianAnswerMs: computeMedian(
			offers.flatMap(({ sentAt, respondedAt }) =>
				respondedAt === undefined ? [] : [Math.max(0, respondedAt - sentAt)],
			),
		),
	};
}

export type Purchase = { product: string; soldAt: number };
export type FirstPurchase = { code: string; product: string; returned: boolean | null };

export function getFirstPurchase(
	purchases: readonly Purchase[],
	{ unfinished, knownSince }: { unfinished: InsightSemester; knownSince: number | undefined },
): FirstPurchase | null {
	const [first, ...later] = [...purchases].sort((a, b) => a.soldAt - b.soldAt);
	if (!first || (knownSince !== undefined && knownSince < first.soldAt)) return null;
	const semester = insightSemester(first.soldAt);
	if (!semester) return null;
	const following = nextSemester(semester);
	const yearLater = nextSemester(following);
	const measured = semesterOrder(yearLater) < semesterOrder(unfinished);
	const returned = later.some(({ soldAt }) => {
		const own = insightSemester(soldAt);
		return own !== null && (sameSemester(own, following) || sameSemester(own, yearLater));
	});
	return {
		code: semesterCode(semester),
		product: first.product,
		returned: measured ? returned : null,
	};
}

export function returnsByFirstProduct(
	companies: readonly { firstPurchase: FirstPurchase | null }[],
	scopeCode: string | null,
) {
	const products = new Map<string, { product: string; companies: number; returned: number }>();
	for (const { firstPurchase } of companies) {
		if (typeof firstPurchase?.returned !== "boolean") continue;
		if (scopeCode !== null && firstPurchase.code !== scopeCode) continue;
		const { product } = firstPurchase;
		const entry = products.get(product) ?? { product, companies: 0, returned: 0 };
		entry.companies += 1;
		entry.returned += Number(firstPurchase.returned);
		products.set(product, entry);
	}
	return [...products.values()].sort(
		(a, b) =>
			b.returned / b.companies - a.returned / a.companies ||
			b.companies - a.companies ||
			a.product.localeCompare(b.product, "nb"),
	);
}

export function topCompanyShare(companies: readonly Pick<InsightCompany, "sales">[], code: string) {
	const amounts = companies
		.map(({ sales }) =>
			sales.reduce((total, sale) => total + (sale.code === code ? sale.ore : 0), 0),
		)
		.filter((ore) => ore > 0)
		.sort((a, b) => b - a);
	const topOre = sum(amounts.slice(0, TOP_COMPANIES));
	return { share: ratio(topOre, sum(amounts)), topOre, paying: amounts.length };
}

export function sumSalesByProduct(
	rows: readonly { product: string; ore: number; quantity: number }[],
) {
	const products = new Map<string, { ore: number; quantity: number }>();
	for (const row of rows) {
		const current = products.get(row.product) ?? { ore: 0, quantity: 0 };
		products.set(row.product, {
			ore: current.ore + row.ore,
			quantity: current.quantity + row.quantity,
		});
	}
	return products;
}
