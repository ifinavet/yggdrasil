import { type CalendarSemester, formatSemesterCode } from "../time";
import { deriveEventSemester, getAttendance, getDemand, type InsightEvent } from "./calculations";
import { getInsightSemester } from "./semesters";

export const APPLICATION_RANK = {
	none: 0,
	declined: 1,
	applied: 2,
	offer: 3,
	confirmed: 4,
} as const;
export type ApplicationState = keyof typeof APPLICATION_RANK;

export const APPLICATION_STATE_LABELS: Record<ApplicationState, string> = {
	none: "Ingen søknad",
	applied: "Søknad til behandling",
	offer: "Tilbud sendt",
	confirmed: "Bekreftet",
	declined: "Takket nei",
};

export function formatCompanyStatus({
	mainSponsor,
	status,
}: Pick<InsightCompany, "mainSponsor" | "status">) {
	return mainSponsor && status === "none" ? "Hovedsponsor" : APPLICATION_STATE_LABELS[status];
}

export type CompanyFeedback = { code: string; ratings: number[]; yes: number; answers: number };
export type CompanySales = {
	code: string;
	ore: number;
	listings: number;
	archivedListings?: number;
};

export type InsightCompany = {
	companyId: string;
	name: string;
	mainSponsor: boolean;
	status: ApplicationState;
	sales: readonly CompanySales[];
	feedback: readonly CompanyFeedback[];
};

export type CompanyStats<C extends InsightCompany = InsightCompany> = {
	company: C;
	companyEvents: InsightEvent[];
	events: number;
	demand: number | null;
	attendance: number | null;
	revenueOre: number;
	listings: number;
	archivedListings: number;
	ratings: number[];
	yes: number;
	answers: number;
	lastEvent: number | null;
	semesters: number;
};

export type OutboundTarget<C extends InsightCompany = InsightCompany> = {
	stats: CompanyStats<C>;
	reasons: string[];
};

const HIGH_DEMAND = 0.8;
const EMPLOYMENT_INTEREST_SHARE = 0.5;
const MIN_ANSWERS = 5;
const HIGH_RATING = 4.2;
const RECENT_SEMESTERS = 2;
const OUTBOUND_SEMESTERS = 6;

export const TENURE_LABELS = [
	"1 semester",
	"2 semestre",
	"3 eller 4 semestre",
	"5 semestre eller flere",
] as const;

export function getSemesterCodeByTime(timestamp: number) {
	const semester = getInsightSemester(timestamp);
	return semester ? formatSemesterCode(semester) : null;
}

function getEventSemesterCode(event: InsightEvent) {
	const semester = deriveEventSemester(event);
	return semester ? formatSemesterCode(semester) : null;
}

export function sumRatings(entries: readonly { ratings: readonly number[] }[]) {
	return [0, 1, 2, 3, 4].map((index) =>
		entries.reduce((total, entry) => total + (entry.ratings[index] ?? 0), 0),
	);
}

export function calculateAverageRating(ratings: readonly number[]) {
	const answers = ratings.reduce((total, count) => total + count, 0);
	if (answers === 0) return null;
	return ratings.reduce((total, count, index) => total + count * (index + 1), 0) / answers;
}

export function getTenureBucket(semesters: number) {
	if (semesters <= 1) return 0;
	if (semesters === 2) return 1;
	return semesters <= 4 ? 2 : 3;
}

export function collectCompanyStats<C extends InsightCompany>(
	companies: readonly C[],
	events: readonly InsightEvent[],
	scopeCode: string | null,
): CompanyStats<C>[] {
	const companyEventGroups = new Map<string, InsightEvent[]>();
	for (const event of events) {
		const list = companyEventGroups.get(event.companyId);
		if (list) list.push(event);
		else companyEventGroups.set(event.companyId, [event]);
	}
	const filterScopeRows = <T extends { code: string }>(rows: readonly T[]) =>
		scopeCode === null ? rows : rows.filter((row) => row.code === scopeCode);
	return companies
		.map((company) => {
			const all = companyEventGroups.get(company.companyId) ?? [];
			const scopeEvents =
				scopeCode === null ? all : all.filter((event) => getEventSemesterCode(event) === scopeCode);
			const until = Math.max(...scopeEvents.map((event) => event.start));
			const feedback = filterScopeRows(company.feedback);
			const sales = filterScopeRows(company.sales);
			return {
				company,
				companyEvents: scopeEvents,
				events: scopeEvents.length,
				demand: getDemand(scopeEvents).demand,
				attendance: getAttendance(scopeEvents).rate,
				revenueOre: sales.reduce((total, sale) => total + sale.ore, 0),
				listings: sales.reduce((total, sale) => total + sale.listings, 0),
				archivedListings: sales.reduce((total, sale) => total + (sale.archivedListings ?? 0), 0),
				ratings: sumRatings(feedback),
				yes: feedback.reduce((total, entry) => total + entry.yes, 0),
				answers: feedback.reduce((total, entry) => total + entry.answers, 0),
				lastEvent: all.length === 0 ? null : Math.max(...all.map((event) => event.start)),
				semesters: new Set(all.filter((event) => event.start <= until).map(getEventSemesterCode))
					.size,
			};
		})
		.filter((stats) => stats.events > 0 || stats.revenueOre > 0 || stats.listings > 0);
}

export const hasRegisteredListings = ({
	listings,
	archivedListings,
}: Pick<CompanyStats, "listings" | "archivedListings">) => listings > archivedListings;

function listOutboundReasons(entry: CompanyStats, recentCodes: ReadonlySet<string>) {
	const reasons: string[] = [];
	if (entry.events === 0 && hasRegisteredListings(entry))
		reasons.push("Kjøper annonser, aldri hatt arrangement");
	if (entry.demand !== null && entry.demand > 1) reasons.push("Fullt med venteliste");
	else if (entry.demand !== null && entry.demand >= HIGH_DEMAND) reasons.push("Høy etterspørsel");
	if (entry.answers >= MIN_ANSWERS && entry.yes / entry.answers >= EMPLOYMENT_INTEREST_SHARE) {
		reasons.push(`${Math.round((entry.yes / entry.answers) * 100)} % vil jobbe der`);
	}
	const rating = calculateAverageRating(entry.ratings);
	if (rating !== null && rating >= HIGH_RATING) reasons.push("Høy fornøydhet");
	const lastCode = entry.lastEvent === null ? null : getSemesterCodeByTime(entry.lastEvent);
	if (lastCode && !recentCodes.has(lastCode))
		reasons.push(`Ikke hatt arrangement siden ${lastCode}`);
	return reasons;
}

export function collectOutboundTargets<C extends InsightCompany>(
	stats: readonly CompanyStats<C>[],
	semesters: readonly CalendarSemester[],
): OutboundTarget<C>[] {
	const codes = semesters.map(formatSemesterCode);
	const recentCodes = new Set(codes.slice(-RECENT_SEMESTERS));
	const outboundCodes = new Set(codes.slice(-OUTBOUND_SEMESTERS));
	const isActive = (entry: CompanyStats) =>
		hasRegisteredListings(entry) ||
		entry.lastEvent === null ||
		outboundCodes.has(getSemesterCodeByTime(entry.lastEvent) ?? "");
	return stats
		.filter((entry) => entry.company.status === "none" && !entry.company.mainSponsor)
		.filter(isActive)
		.map((entry) => ({ stats: entry, reasons: listOutboundReasons(entry, recentCodes) }))
		.filter((target) => target.reasons.length > 0)
		.sort(
			(a, b) =>
				b.reasons.length - a.reasons.length ||
				(b.stats.demand ?? 0) - (a.stats.demand ?? 0) ||
				b.stats.revenueOre - a.stats.revenueOre,
		);
}
