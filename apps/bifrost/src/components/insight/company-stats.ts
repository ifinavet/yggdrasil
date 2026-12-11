import type { api } from "@workspace/backend/convex/api";
import {
	attendanceOf,
	demandOf,
	type InsightEvent,
	semesterCode,
	semesterOfEvent,
} from "@workspace/shared/insight";
import type { FunctionReturnType } from "convex/server";

export type CompaniesData = FunctionReturnType<typeof api.engagement.insight.companies>;
export type Company = CompaniesData["companies"][number];

export type CompanyStats = {
	company: Company;
	own: InsightEvent[];
	events: number;
	demand: number | null;
	attendance: number | null;
	revenueOre: number;
	listings: number;
	ratings: number[];
	yes: number;
	answers: number;
	lastEvent: number | null;
	semesters: number;
};

function codeOf(event: InsightEvent) {
	const semester = semesterOfEvent(event);
	return semester ? semesterCode(semester) : null;
}

export function averageRating(ratings: readonly number[]) {
	const answers = ratings.reduce((total, count) => total + count, 0);
	if (answers === 0) return null;
	return ratings.reduce((total, count, index) => total + count * (index + 1), 0) / answers;
}

export function collectCompanyStats(
	data: CompaniesData,
	events: readonly InsightEvent[],
	scopeCode: string | null,
): CompanyStats[] {
	const byCompany = new Map<string, InsightEvent[]>();
	for (const event of events) {
		const list = byCompany.get(event.companyId) ?? [];
		list.push(event);
		byCompany.set(event.companyId, list);
	}
	const inScope = <T extends { code: string }>(rows: readonly T[]) =>
		scopeCode === null ? rows : rows.filter((row) => row.code === scopeCode);
	return data.companies
		.map((company) => {
			const all = byCompany.get(company.companyId) ?? [];
			const own = scopeCode === null ? all : all.filter((event) => codeOf(event) === scopeCode);
			const until = Math.max(...own.map((event) => event.start));
			const ratings = [0, 0, 0, 0, 0];
			let yes = 0;
			let answers = 0;
			for (const entry of inScope(company.feedback)) {
				entry.ratings.forEach((count, index) => {
					ratings[index] = (ratings[index] ?? 0) + count;
				});
				yes += entry.yes;
				answers += entry.answers;
			}
			const sales = inScope(company.sales);
			return {
				company,
				own,
				events: own.length,
				demand: demandOf(own).demand,
				attendance: attendanceOf(own).rate,
				revenueOre: sales.reduce((total, sale) => total + sale.ore, 0),
				listings: sales.reduce((total, sale) => total + sale.listings, 0),
				ratings,
				yes,
				answers,
				lastEvent: all.length === 0 ? null : Math.max(...all.map((event) => event.start)),
				semesters: new Set(all.filter((event) => event.start <= until).map(codeOf)).size,
			};
		})
		.filter((stats) => stats.events > 0 || stats.revenueOre > 0 || stats.listings > 0);
}
