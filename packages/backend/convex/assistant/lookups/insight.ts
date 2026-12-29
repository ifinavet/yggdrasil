import {
	averageRating,
	type CompanyStats,
	collectCompanyStats,
	FIRST_INSIGHT_SEMESTER,
	formatRating,
	formatShare,
	getAttendance,
	getDemand,
	type InsightSemester,
	inSemester,
	insightSemesters,
	sameSemester,
	semesterCode,
	semesterName,
	sumAdmissions,
	sumSalesByProduct,
} from "@workspace/shared/insight";
import { hourStart, isSemesterRunning, latestSemester } from "@workspace/shared/time";
import { sum } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import { type Found, type Lookup, lookup, nothing } from "./define";

const MAX_COMPANIES = 80;
const MAX_MATCHES = 3;
const MAX_HISTORY = 40;
const HISTORY_FOR_ALL_INTERNALS = /^(?:event|listing|order|report)-/;

const PATH = "/insight";
const since = semesterName(FIRST_INSIGHT_SEMESTER).toLowerCase();

const insight = api.engagement.insight;
type Figures = {
	events: FunctionReturnType<typeof insight.events>;
	students: FunctionReturnType<typeof insight.students>;
	revenue: FunctionReturnType<typeof insight.revenue>;
};

function satisfaction(ratings: readonly number[]) {
	const average = averageRating(ratings);
	return average === null
		? undefined
		: { average: `${formatRating(average)} av 5`, answers: sum(ratings) };
}

const share = (part: number, whole: number) => (whole > 0 ? formatShare(part / whole) : undefined);

function semesterFigures(semester: InsightSemester, { events, students, revenue }: Figures) {
	const code = semesterCode(semester);
	const ofSemester = (row: { code: string }) => row.code === code;
	const held = events.filter((event) => inSemester(event, semester));
	const { rate, ...attendance } = getAttendance(held);
	const participation = students.participation.find(ofSemester);
	const feedback = students.feedback.find(ofSemester);
	const prikker = students.prikker.semesters.find(ofSemester);
	const admissions = sumAdmissions(students.admissions.filter(ofSemester));
	const declines = revenue.declines.semesters.find(ofSemester);
	const sales = revenue.rows.filter(ofSemester);
	return {
		eventsHeld: held.length,
		registered: sum(held, ({ registered }) => registered),
		...pick(getDemand(held), ["seats", "wanted"]),
		attendance: rate === null ? "ikke ført" : { rate: formatShare(rate), ...attendance },
		uniqueStudents: participation?.students,
		firstTimeStudents: participation?.first,
		satisfaction: feedback && satisfaction(feedback.ratings),
		wouldWorkThere: feedback && share(feedback.workYes, feedback.workAnswers),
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

export const statistics: Lookup = lookup({
	description: `Hent tall per semester siden ${since}: arrangementer, påmeldte, plasser (seats), ønsket medregnet venteliste (wanted), oppmøte, ulike studenter, vurderinger, prikker, søkere til Navet, salg per produkt uten mva, tilbud bedrifter takket nei til, og hva som er avtalt for neste semester. Oppmøte er regnet av de påmeldte på arrangementene der alt oppmøte er ført (eligible av held).`,
	input: nothing,
	find: async (ctx) => {
		const now = hourStart(Date.now());
		const [events, students, revenue] = await Promise.all([
			ctx.runQuery(insight.events, { now }),
			ctx.runQuery(insight.students, { now }),
			ctx.runQuery(insight.revenue, { now }),
		]);
		const latest = latestSemester(now);
		const semesters = insightSemesters(now)
			.reverse()
			.map((semester) => ({
				semester: semesterName(semester),
				finished: !(isSemesterRunning(now) && sameSemester(semester, latest)),
				...semesterFigures(semester, { events, students, revenue }),
			}));
		const { target, ...confirmed } = pick(revenue.budget, [
			"target",
			"confirmedEvents",
			"confirmedListings",
			"confirmedOre",
		]);
		return {
			title: "Innsikt i Bifrost",
			path: PATH,
			data: [{ nextSemester: semesterName(target), ...confirmed }, ...semesters],
		};
	},
});

const companyFigures = (stats: CompanyStats) => ({
	...pick(stats.company, ["name", "mainSponsor"]),
	...pick(stats, ["events", "lastEvent", "listings", "revenueOre"]),
	attendance: stats.attendance === null ? undefined : formatShare(stats.attendance),
	satisfaction: satisfaction(stats.ratings),
	wouldWorkThere: share(stats.yes, stats.answers),
});

async function getCompanyStats(ctx: ActionCtx) {
	const now = hourStart(Date.now());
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
		path: PATH,
		data: [
			{ companies: ranked.length, shown: Math.min(ranked.length, MAX_COMPANIES) },
			...ranked.slice(0, MAX_COMPANIES).map(companyFigures),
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
			const own = stats.find(({ company }) => company.companyId === companyId);
			return {
				title,
				path: PATH,
				data: {
					...(own && companyFigures(own)),
					history: history
						.filter(({ id }) => HISTORY_FOR_ALL_INTERNALS.test(id))
						.slice(0, MAX_HISTORY)
						.map((item) => pick(item, ["at", "label", "detail"])),
				},
			};
		}),
	);
}

export const companies: Lookup = lookup({
	description: `Hent bedriftene Navet har hatt med å gjøre siden ${since}, med salg uten mva. Med navn får du også arrangementene og stillingsannonsene til bedriften, uten navn får du alle for å sammenligne, flest arrangementer først.`,
	input: z.object({
		name: z.string().min(1).max(100).optional().describe("Navnet på én bedrift."),
	}),
	find: (ctx, { name }): Promise<Found | Found[]> =>
		name ? getCompany(ctx, name) : getCompanies(ctx),
});
