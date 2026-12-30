import {
	APPLICATION_STATE_LABELS,
	type CompanyStats,
	calculateAverageRating,
	collectCompanyStats,
	formatInsightSemester,
	formatRating,
	formatSemesterCode,
	formatShare,
	getAttendance,
	getDemand,
	type InsightSemester,
	isSameSemester,
	isSemesterEvent,
	listInsightSemesters,
	sumAdmissions,
	sumSalesByProduct,
} from "@workspace/shared/insight";
import { getHourStart, getLatestSemester, isSemesterRunning } from "@workspace/shared/time";
import { sum } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import {
	defineLookup,
	type Found,
	INSIGHT_PATH,
	INSIGHT_SINCE,
	type Lookup,
	noInput,
} from "./define";

const MAX_COMPANIES = 80;
const MAX_MATCHES = 3;
const MAX_HISTORY = 40;
const HISTORY_FOR_ALL_INTERNALS = /^(?:event|listing|order|report)-/;

const insight = api.engagement.insight;
type Figures = {
	events: FunctionReturnType<typeof insight.events>;
	students: FunctionReturnType<typeof insight.students>;
	revenue: FunctionReturnType<typeof insight.revenue>;
};

function summarizeRatings(ratings: readonly number[]) {
	const average = calculateAverageRating(ratings);
	return average === null
		? undefined
		: { average: `${formatRating(average)} av 5`, answers: sum(ratings) };
}

const getShare = (part: number, whole: number) =>
	whole > 0 ? formatShare(part / whole) : undefined;

function getSemesterFigures(semester: InsightSemester, { events, students, revenue }: Figures) {
	const code = formatSemesterCode(semester);
	const isInSemester = (row: { code: string }) => row.code === code;
	const heldEvents = events.filter((event) => isSemesterEvent(event, semester));
	const { rate, ...attendance } = getAttendance(heldEvents);
	const participation = students.participation.find(isInSemester);
	const feedback = students.feedback.find(isInSemester);
	const prikker = students.prikker.semesters.find(isInSemester);
	const admissions = sumAdmissions(students.admissions.filter(isInSemester));
	const declines = revenue.declines.semesters.find(isInSemester);
	const sales = revenue.rows.filter(isInSemester);
	return {
		eventsHeld: heldEvents.length,
		registered: sum(heldEvents, ({ registered }) => registered),
		...pick(getDemand(heldEvents), ["seats", "wanted"]),
		attendance: rate === null ? "ikke ført" : { rate: formatShare(rate), ...attendance },
		uniqueStudents: participation?.students,
		firstTimeStudents: participation?.first,
		satisfaction: feedback && summarizeRatings(feedback.ratings),
		wouldWorkThere: feedback && getShare(feedback.workYes, feedback.workAnswers),
		prikker: prikker && pick(prikker, ["prikker", "studentsWithPrikk"]),
		admissions: admissions && pick(admissions, ["applications", "accepted"]),
		salesOre: sum(sales, ({ ore }) => ore),
		products: [...sumSalesByProduct(sales)].map(([name, sold]) => ({
			name,
			...pick(sold, ["ore", "quantity"]),
		})),
		declinedOffers: declines && pick(declines, ["reasons", "withoutReason"]),
	};
}

export const statistics: Lookup = defineLookup({
	description: `Hent tall per semester siden ${INSIGHT_SINCE}: arrangementer, påmeldte, plasser (seats), ønsket medregnet venteliste (wanted), oppmøte, ulike studenter, vurderinger, prikker, søkere til Navet, salg per produkt uten mva, tilbud bedrifter takket nei til, og hva som er avtalt for neste semester. Oppmøte er regnet av de påmeldte på arrangementene der alt oppmøte er ført (eligible av held).`,
	input: noInput,
	find: async (ctx) => {
		const now = getHourStart(Date.now());
		const [events, students, revenue] = await Promise.all([
			ctx.runQuery(insight.events, { now }),
			ctx.runQuery(insight.students, { now }),
			ctx.runQuery(insight.revenue, { now }),
		]);
		const latest = getLatestSemester(now);
		const semesters = listInsightSemesters(now)
			.reverse()
			.map((semester) => ({
				semester: formatInsightSemester(semester),
				finished: !(isSemesterRunning(now) && isSameSemester(semester, latest)),
				...getSemesterFigures(semester, { events, students, revenue }),
			}));
		const { target, ...confirmed } = pick(revenue.budget, [
			"target",
			"confirmedEvents",
			"confirmedListings",
			"confirmedOre",
		]);
		return {
			title: "Innsikt i Bifrost",
			path: INSIGHT_PATH,
			data: [{ nextSemester: formatInsightSemester(target), ...confirmed }, ...semesters],
		};
	},
});

const getCompanyFigures = (stats: CompanyStats) => ({
	...pick(stats.company, ["name", "mainSponsor"]),
	...pick(stats, ["events", "lastEvent", "listings", "revenueOre"]),
	nextSemester: APPLICATION_STATE_LABELS[stats.company.status],
	wantedShare: stats.demand === null ? undefined : formatShare(stats.demand),
	attendance: stats.attendance === null ? undefined : formatShare(stats.attendance),
	satisfaction: summarizeRatings(stats.ratings),
	wouldWorkThere: getShare(stats.yes, stats.answers),
});

async function getCompanyStats(ctx: ActionCtx) {
	const now = getHourStart(Date.now());
	const [events, { companies }] = await Promise.all([
		ctx.runQuery(insight.events, { now }),
		ctx.runQuery(insight.companies, { now }),
	]);
	return collectCompanyStats(companies, events, null);
}

async function getCompanies(ctx: ActionCtx) {
	const ranked = (await getCompanyStats(ctx)).sort(
		(a, b) => b.events - a.events || b.revenueOre - a.revenueOre,
	);
	return {
		title: "Bedrifter i Innsikt",
		path: INSIGHT_PATH,
		data: [
			{ companies: ranked.length, shown: Math.min(ranked.length, MAX_COMPANIES) },
			...ranked.slice(0, MAX_COMPANIES).map(getCompanyFigures),
		],
	};
}

async function getCompany(ctx: ActionCtx, name: string) {
	const [found, stats] = await Promise.all([
		ctx.runQuery(api.companies.queries.searchByName, { searchQuery: name }),
		getCompanyStats(ctx),
	]);
	return await Promise.all(
		found.slice(0, MAX_MATCHES).map(async ({ _id: companyId, name: title }) => {
			const history = await ctx.runQuery(api.companies.history.getHistory, { companyId });
			const companyStats = stats.find(({ company }) => company.companyId === companyId);
			return {
				title,
				path: INSIGHT_PATH,
				data: {
					...(companyStats && getCompanyFigures(companyStats)),
					history: history
						.filter(({ id }) => HISTORY_FOR_ALL_INTERNALS.test(id))
						.slice(0, MAX_HISTORY)
						.map((item) => pick(item, ["at", "label", "detail"])),
				},
			};
		}),
	);
}

export const companies: Lookup = defineLookup({
	description: `Hent bedriftene Navet har hatt med å gjøre siden ${INSIGHT_SINCE}, med salg uten mva. Med navn får du også arrangementene og stillingsannonsene til bedriften, uten navn får du alle for å sammenligne, flest arrangementer først. wantedShare er de som ville være med, medregnet venteliste, av plassene. nextSemester er hvor langt bedriften er kommet i søknaden for neste semester.`,
	input: z.object({
		name: z.string().min(1).max(100).optional().describe("Navnet på én bedrift."),
	}),
	find: (ctx, { name }): Promise<Found | Found[]> =>
		name ? getCompany(ctx, name) : getCompanies(ctx),
});
