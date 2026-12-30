import {
	type CompanyStats,
	calculateAverageRating,
	calculateProgramReach,
	collectCompanyStats,
	FIRST_INSIGHT_SEMESTER,
	formatInsightSemester,
	formatRating,
	formatSemesterCode,
	formatShare,
	formatShortProgramName,
	getAttendance,
	getDemand,
	type InsightSemester,
	isSameSemester,
	isSemesterEvent,
	listInsightSemesters,
	SMALL_PROGRAM,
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
import { defineLookup, type Found, type Lookup, noInput } from "./define";

const MAX_COMPANIES = 80;
const MAX_MATCHES = 3;
const MAX_HISTORY = 40;
const HISTORY_FOR_ALL_INTERNALS = /^(?:event|listing|order|report)-/;

const PATH = "/insight";
const since = formatInsightSemester(FIRST_INSIGHT_SEMESTER).toLowerCase();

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
	description: `Hent tall per semester siden ${since}: arrangementer, påmeldte, plasser (seats), ønsket medregnet venteliste (wanted), oppmøte, ulike studenter, vurderinger, prikker, søkere til Navet, salg per produkt uten mva, tilbud bedrifter takket nei til, og hva som er avtalt for neste semester. Oppmøte er regnet av de påmeldte på arrangementene der alt oppmøte er ført (eligible av held).`,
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
			path: PATH,
			data: [{ nextSemester: formatInsightSemester(target), ...confirmed }, ...semesters],
		};
	},
});

export const studyPrograms: Lookup = defineLookup({
	description: `Hent oppmøtet per studieprogram i det nyeste semesteret, lavest andel først. students er aktive studenter med profil hos Navet, ikke alle på studiet. Hver student telles én gang: attended har kommet på noe, missed var påmeldt, men kom aldri, undecided er påmeldt uten at oppmøtet er ført, og notRegistered har ikke vært påmeldt noe, medregnet dem som bare sto på venteliste eller meldte seg av. seats er påmeldinger der alt oppmøte er ført, og seatsAttended er de som møtte. De mangler under ${SMALL_PROGRAM} påmeldinger. tooFewStudents er enkeltemner og program med under ${SMALL_PROGRAM} studenter, som du ikke kan si noe om.`,
	input: noInput,
	find: async (ctx) => {
		const now = getHourStart(Date.now());
		const [{ reach }, { program: attendance }] = await Promise.all([
			ctx.runQuery(insight.students, { now }),
			ctx.runQuery(insight.attendanceDetail, { now }),
		]);
		const { programs, small } = calculateProgramReach(reach);
		const seatsByProgram = new Map(
			attendance
				.filter(({ seats }) => seats >= SMALL_PROGRAM)
				.map(({ label, seats, attended }) => [
					formatShortProgramName(label),
					{ seats, seatsAttended: attended },
				]),
		);
		return {
			title: `Studieprogram ${formatInsightSemester(getLatestSemester(now)).toLowerCase()}`,
			path: `${PATH}?tab=studenter`,
			data: [
				{ finished: !isSemesterRunning(now), tooFewStudents: small.map(({ label }) => label) },
				...programs.map(({ label, population, attended, missed, undecided }) => ({
					program: label,
					students: population,
					attendedShare: getShare(attended, population),
					attended,
					missed,
					undecided,
					notRegistered: population - attended - missed - undecided,
					...seatsByProgram.get(label),
				})),
			],
		};
	},
});

const getCompanyFigures = (stats: CompanyStats) => ({
	...pick(stats.company, ["name", "mainSponsor"]),
	...pick(stats, ["events", "lastEvent", "listings", "revenueOre"]),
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
		path: PATH,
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
				path: PATH,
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
	description: `Hent bedriftene Navet har hatt med å gjøre siden ${since}, med salg uten mva. Med navn får du også arrangementene og stillingsannonsene til bedriften, uten navn får du alle for å sammenligne, flest arrangementer først.`,
	input: z.object({
		name: z.string().min(1).max(100).optional().describe("Navnet på én bedrift."),
	}),
	find: (ctx, { name }): Promise<Found | Found[]> =>
		name ? getCompany(ctx, name) : getCompanies(ctx),
});
