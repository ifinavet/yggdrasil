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

const HIGH_DEMAND = 0.8;
const WANT_TO_WORK_SHARE = 0.5;
const MIN_ANSWERS = 5;
const HIGH_RATING = 4.2;

export type OutboundTarget = { stats: CompanyStats; reasons: string[] };

export function collectOutboundTargets(
	stats: readonly CompanyStats[],
	recentCodes: ReadonlySet<string>,
	codeOf: (timestamp: number) => string | null,
): OutboundTarget[] {
	return stats
		.filter((entry) => entry.company.status === "none" && !entry.company.mainSponsor)
		.map((entry) => {
			const reasons: string[] = [];
			if (entry.events === 0 && entry.listings > 0)
				reasons.push("Kjøper annonser, aldri hatt arrangement");
			if (entry.demand !== null && entry.demand > 1) reasons.push("Fullt med venteliste");
			else if (entry.demand !== null && entry.demand >= HIGH_DEMAND)
				reasons.push("Høy etterspørsel");
			if (entry.answers >= MIN_ANSWERS && entry.yes / entry.answers >= WANT_TO_WORK_SHARE) {
				reasons.push(`${Math.round((entry.yes / entry.answers) * 100)} % vil jobbe der`);
			}
			const rating = averageRating(entry.ratings);
			if (rating !== null && rating >= HIGH_RATING) reasons.push("Høy fornøydhet");
			const lastCode = entry.lastEvent === null ? null : codeOf(entry.lastEvent);
			if (lastCode && !recentCodes.has(lastCode)) {
				reasons.push(`Ikke hatt arrangement siden ${lastCode}`);
			}
			return { stats: entry, reasons };
		})
		.filter((target) => target.reasons.length > 0)
		.sort(
			(a, b) =>
				b.reasons.length - a.reasons.length ||
				(b.stats.demand ?? 0) - (a.stats.demand ?? 0) ||
				b.stats.revenueOre - a.stats.revenueOre,
		);
}
