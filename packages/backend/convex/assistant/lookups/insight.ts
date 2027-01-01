import {
	type CompanyStats,
	calculateAverageRating,
	calculateProgramReach,
	collectCompanyStats,
	collectOutboundTargets,
	formatCompanyStatus,
	formatInsightSemester,
	formatRating,
	formatShare,
	formatShortProgramName,
	getAttendance,
	getAverageTurnout,
	getDemand,
	isSameSemester,
	isSemesterEvent,
	listInsightSemesters,
	SMALL_PROGRAM,
	sumAdmissions,
	sumSalesByProduct,
} from "@workspace/shared/insight";
import {
	type CalendarSemester,
	formatSemesterCode,
	getHourStart,
	getLatestSemester,
	isSemesterRunning,
} from "@workspace/shared/time";
import { sum } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import {
	ARCHIVE_NOTE,
	defineLookup,
	INSIGHT_PATH,
	INSIGHT_START_LABEL,
	LISTING_ARCHIVE_NOTE,
	type Lookup,
	type LookupResult,
	noInput,
} from "./define";

const FORECAST_RULES = `Slik lager du en prognose:
- Hent get_semester_plan for hvert plannedSemester. Regn ut vår og høst hver for seg, og legg dem sammen til slutt.
- Er applicationDeadline for et plannedSemester passert, er prognosen lowEvents til highEvents. Legg ikke til noe fra tidligere år. Et upublisert arrangement i semesterplanen som ikke kom fra en søknad, kommer i tillegg. Tar Navet fortsatt imot søknader, kan du nevne at enkelte kan komme sent.
- Et semester der fristen mangler eller ikke er passert, og semestre lenger fram, anslår du fra de to siste semestrene av samme slag, vår for vår og høst for høst. Er semesteret planlagt, er anslaget aldri lavere enn lowEvents. Bruk ikke et snitt over flere år når tallene har falt.
- Er det planlagte semesteret svakere enn de forrige, går spennet for senere semestre av samme slag fra det nivået til det svakeste av de to siste. Regn ikke med at nivået tar seg opp igjen uten at søknadene viser det.
- Bedrifter uten søknad teller aldri med. outreachReasons er forslag til hvem Navet kan kontakte, og viser ikke at bedriften er interessert.
- Sammenlign hvert semester du har anslått med de to siste av samme slag før du svarer. Er anslaget høyere enn begge, er det for høyt, med mindre lowEvents alene er høyere.
- Gi et spenn, og skriv hva som er bekreftet, hva som venter på svar, og hva som er anslag. Si at tall mer enn ett år fram er grove.`;

const STATISTICS_LEGEND = `Slik leser du tallene per semester:
- seats er plasser, og wanted er påmeldte medregnet venteliste. Oppmøte er regnet av de påmeldte på arrangementene der alt oppmøte er ført (eligible av held).
- plannedSemester er semesteret som pågår, og det neste. confirmedEvents er bekreftede arrangementer som ikke er holdt, og bookedOre er verdien av dem. For det neste semesteret er confirmedListings solgte stillingsannonser, og confirmedOre har dem med. Arrangementer uten produkt og utkast uten søknad er ikke med der.
- undecidedCompanies er bedrifter med en søknad eller et tilbud som ikke er avgjort, og offerLowOre til offerHighOre er verdien av tilbudene som venter på svar.
- lowEvents er det som er holdt i semesteret pluss confirmedEvents, og highEvents har undecidedCompanies i tillegg.`;

const PROGRAM_LEGEND = `Slik leser du tallene per studieprogram:
- students er aktive studenter med profil hos Navet, ikke alle på studiet. Hver student telles én gang: attended har kommet på noe, missed var påmeldt, men kom aldri, undecided er påmeldt uten at oppmøtet er ført, og notRegistered har ikke vært påmeldt noe, medregnet dem som bare sto på venteliste eller meldte seg av.
- seats er påmeldinger der alt oppmøte er ført, og seatsAttended er de som møtte. De mangler under ${SMALL_PROGRAM} påmeldinger.
- tooFewStudents er enkeltemner og program med under ${SMALL_PROGRAM} studenter, som du ikke kan si noe om.`;

const COMPANY_LEGEND = `Slik leser du tallene per bedrift:
- wantedShare er påmeldte og venteliste av plassene. archivedListings er allerede talt med i listings for bedriften.
- applicationState er søknaden for applicationSemester, og «Ingen søknad» gjelder også en søknad som er avslått eller trukket. Tell aldri søknader her, men i get_semester_plan.
- outreachReasons er grunnene til å kontakte en bedrift uten søknad, og wouldWorkThere er andelen av svarene (answers) fra studenter som vil jobbe der.`;

const MAX_COMPANIES = 80;
const MAX_MATCHES = 3;
const MAX_HISTORY = 40;
const INTERNAL_HISTORY_PATTERN = /^(?:event|listing|order|report)-/;

const insight = api.engagement.insight;
type Revenue = FunctionReturnType<typeof insight.revenue>;
type Figures = {
	events: FunctionReturnType<typeof insight.events>;
	students: FunctionReturnType<typeof insight.students>;
	revenue: Revenue;
};

function summarizeRatings(ratings: readonly number[]) {
	const average = calculateAverageRating(ratings);
	return average === null
		? undefined
		: { average: `${formatRating(average)} av 5`, answers: sum(ratings) };
}

const getShare = (part: number, whole: number) =>
	whole > 0 ? formatShare(part / whole) : undefined;

const summarizeInterest = (yes: number, answers: number) =>
	answers > 0 ? { share: getShare(yes, answers), answers } : undefined;

function getSemesterFigures(semester: CalendarSemester, { events, students, revenue }: Figures) {
	const code = formatSemesterCode(semester);
	const isInSemester = (row: { code: string }) => row.code === code;
	const heldEvents = events.filter((event) => isSemesterEvent(event, semester));
	const { rate, ...attendance } = getAttendance(heldEvents);
	const demand = getDemand(heldEvents);
	const turnout = getAverageTurnout(heldEvents);
	const isArchived = heldEvents.length > 0 && demand.events === 0;
	const participation = students.participation.find(isInSemester);
	const feedback = students.feedback.find(isInSemester);
	const prikker = students.prikker.semesters.find(isInSemester);
	const admissions = sumAdmissions(students.admissions.filter(isInSemester));
	const declines = revenue.declines.semesters.find(isInSemester);
	const sales = revenue.rows.filter(isInSemester);
	const archivedListings = sum(
		revenue.archivedListings.filter(isInSemester),
		({ quantity }) => quantity,
	);
	return {
		eventsHeld: heldEvents.length,
		...(!isArchived && {
			registered: sum(heldEvents, ({ registered }) => registered),
			...pick(demand, ["seats", "wanted"]),
		}),
		attendedPerEvent:
			turnout.average === null
				? undefined
				: { average: Math.round(turnout.average), events: turnout.measuredCount },
		attendance: rate === null ? "ikke ført" : { rate: formatShare(rate), ...attendance },
		uniqueStudents: participation?.students,
		firstTimeStudents: participation?.first,
		satisfaction: feedback && summarizeRatings(feedback.ratings),
		wouldWorkThere: feedback && summarizeInterest(feedback.workYes, feedback.workAnswers),
		prikker: prikker && pick(prikker, ["prikker", "studentsWithPrikk"]),
		admissions: admissions && pick(admissions, ["applications", "accepted"]),
		salesOre: sum(sales, ({ ore }) => ore),
		products: [...sumSalesByProduct(sales)].map(([name, sold]) => ({
			name,
			...pick(sold, ["ore", "quantity"]),
		})),
		archivedListings: archivedListings || undefined,
		declinedOffers: declines && pick(declines, ["reasons", "withoutReason"]),
	};
}

function getPlannedFigures(budget: Revenue["budget"], eventsHeld = 0) {
	const { target, confirmedEvents, undecidedCompanies } = budget;
	const lowEvents = eventsHeld + confirmedEvents;
	return {
		plannedSemester: formatInsightSemester(target),
		lowEvents,
		highEvents: lowEvents + undecidedCompanies,
		...pick(budget, [
			"applicationDeadline",
			"confirmedEvents",
			"undecidedCompanies",
			"bookedOre",
			"offerLowOre",
			"offerHighOre",
		]),
	};
}

async function findSemesterFigures(ctx: ActionCtx) {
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
	return {
		title: "Innsikt i Bifrost",
		path: INSIGHT_PATH,
		data: [
			...(isSemesterRunning(now)
				? [getPlannedFigures(revenue.openBudget, semesters[0]?.eventsHeld)]
				: []),
			{
				...getPlannedFigures(revenue.budget),
				...pick(revenue.budget, ["confirmedListings", "confirmedOre"]),
			},
			...semesters,
		],
	};
}

const SEMESTER_RULES = [STATISTICS_LEGEND, ARCHIVE_NOTE, LISTING_ARCHIVE_NOTE];

export const statistics: Lookup = defineLookup({
	description: `Hent tall per semester siden ${INSIGHT_START_LABEL}: arrangementer, påmeldte, plasser, venteliste, oppmøte, ulike studenter, vurderinger, prikker, søkere til Navet, salg per produkt uten mva, tilbud bedrifter takket nei til, og hva som er planlagt framover. Bruk den for antall, salg og utvikling i Navet til nå.`,
	rules: SEMESTER_RULES,
	input: noInput,
	find: findSemesterFigures,
});

export const forecast: Lookup = defineLookup({
	description:
		"Hent grunnlaget for en prognose: tallene per semester til nå og det som er planlagt. Bruk den, og ikke get_statistics, når brukeren lurer på hvor mange arrangementer det blir, hvor mye Navet kommer til å selge, eller noe annet om tiden framover.",
	rules: [...SEMESTER_RULES, FORECAST_RULES],
	input: noInput,
	find: findSemesterFigures,
});

export const studyPrograms: Lookup = defineLookup({
	description:
		"Hent oppmøtet per studieprogram i det nyeste semesteret, lavest andel først, med hvor mange studenter Navet når på hvert program.",
	rules: [PROGRAM_LEGEND],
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
			path: `${INSIGHT_PATH}?tab=studenter`,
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

const getCompanyFigures = (stats: CompanyStats, outreachReasons?: readonly string[]) => ({
	...pick(stats.company, ["name", "mainSponsor"]),
	...pick(stats, ["events", "lastEvent", "listings", "archivedListings", "revenueOre"]),
	applicationState: formatCompanyStatus(stats.company),
	outreachReasons,
	wantedShare: stats.demand === null ? undefined : formatShare(stats.demand),
	attendance: stats.attendance === null ? undefined : formatShare(stats.attendance),
	satisfaction: summarizeRatings(stats.ratings),
	wouldWorkThere: summarizeInterest(stats.yes, stats.answers),
});

async function getCompanyStats(ctx: ActionCtx) {
	const now = getHourStart(Date.now());
	const [events, { companies, target }] = await Promise.all([
		ctx.runQuery(insight.events, { now }),
		ctx.runQuery(insight.companies, { now }),
	]);
	const stats = collectCompanyStats(companies, events, null);
	const reasonsById = new Map<string, string[]>(
		collectOutboundTargets(stats, listInsightSemesters(now)).map(
			({ stats: { company }, reasons }) => [company.companyId, reasons],
		),
	);
	return { stats, reasonsById, applicationSemester: formatInsightSemester(target) };
}

async function getCompanies(ctx: ActionCtx) {
	const { stats, reasonsById, applicationSemester } = await getCompanyStats(ctx);
	const listReasons = ({ company }: CompanyStats) => reasonsById.get(company.companyId);
	const shownCompanies = stats
		.sort((a, b) => b.events - a.events || b.revenueOre - a.revenueOre)
		.sort((a, b) => Number(Boolean(listReasons(b))) - Number(Boolean(listReasons(a))))
		.slice(0, MAX_COMPANIES);
	return {
		title: "Bedrifter i Innsikt",
		path: INSIGHT_PATH,
		data: [
			{ companies: stats.length, shown: shownCompanies.length, applicationSemester },
			...shownCompanies.map((entry) => getCompanyFigures(entry, listReasons(entry))),
		],
	};
}

async function getCompany(ctx: ActionCtx, name: string, isChannel: boolean) {
	const [found, { stats, reasonsById, applicationSemester }] = await Promise.all([
		ctx.runQuery(api.companies.queries.searchByName, { searchQuery: name }),
		getCompanyStats(ctx),
	]);
	return await Promise.all(
		found.slice(0, MAX_MATCHES).map(async ({ _id: companyId, name: title, ...profile }) => {
			const [history, contacts, billingAddresses] = await Promise.all([
				ctx.runQuery(api.companies.history.getHistory, { companyId }),
				ctx.runQuery(api.companies.contacts.list, { companyId }),
				ctx.runQuery(api.companies.billingAddresses.list, { companyId }),
			]);
			const companyStats = stats.find(({ company }) => company.companyId === companyId);
			return {
				title,
				path: INSIGHT_PATH,
				data: {
					applicationSemester,
					...(companyStats && getCompanyFigures(companyStats, reasonsById.get(companyId))),
					...pick(profile, ["orgNumber", "description"]),
					contacts: contacts.map((contact) =>
						pick(contact, isChannel ? ["name", "email"] : ["name", "email", "phone"]),
					),
					...(!isChannel && {
						billingAddresses: billingAddresses.map((row) => pick(row, ["address", "email"])),
					}),
					history: history
						.filter(({ id }) => INTERNAL_HISTORY_PATTERN.test(id))
						.slice(0, MAX_HISTORY)
						.map((item) => pick(item, ["at", "label", "detail"])),
				},
			};
		}),
	);
}

export const companies: Lookup = defineLookup({
	description: `Hent bedriftene Navet har hatt med å gjøre siden ${INSIGHT_START_LABEL}, med arrangementer, stillingsannonser og salg uten mva. Med navn får du også beskrivelsen, kontaktpersonene, fakturaadressene, arrangementene og stillingsannonsene til bedriften. Uten navn får du alle for å sammenligne, de som er verdt å kontakte først, og så flest arrangementer. Søknadene ligger i get_semester_plan.`,
	rules: [COMPANY_LEGEND, ARCHIVE_NOTE, LISTING_ARCHIVE_NOTE],
	input: z.object({
		name: z.string().min(1).max(100).optional().describe("Navnet på én bedrift."),
	}),
	find: (ctx, { name }, isChannel): Promise<LookupResult | LookupResult[]> =>
		name ? getCompany(ctx, name, isChannel) : getCompanies(ctx),
});
