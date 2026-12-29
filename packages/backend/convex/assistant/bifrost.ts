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
import {
	formatCount,
	formatNokFromOre,
	formatVolumeTier,
	NO_FIXED_PRICE_LABEL,
	PRODUCT_CATEGORY_LABELS,
} from "@workspace/shared/products";
import { DECLINE_REASON_LABELS, DECLINE_REASONS } from "@workspace/shared/semester/labels";
import {
	DATE_PATTERNS,
	formatDay,
	formatOsloDate,
	hourStart,
	isSemesterRunning,
	latestSemester,
	TERM_BY_SEMESTER,
} from "@workspace/shared/time";
import { matchesSearch, sum } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import { api, internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx } from "../functions";
import { bifrostOrigin, midgardOrigin } from "../lib/origins";
import type { Entry } from "./library";

const MAX_COMPANIES = 80;
const MAX_MATCHES = 3;
const MAX_HISTORY = 40;
const MAX_LISTINGS = 60;
const MAX_MATCHED_EVENTS = 10;

const insight = api.engagement.insight;
type Events = FunctionReturnType<typeof insight.events>;
type Students = FunctionReturnType<typeof insight.students>;
type Revenue = FunctionReturnType<typeof insight.revenue>;
type SemesterEvent = FunctionReturnType<typeof api.events.queries.getAll>[number];

const onDay = (timestamp: number) => formatOsloDate(timestamp, DATE_PATTERNS.numericDate);
const joinLines = (...parts: (string | null | undefined | false)[]) =>
	parts.filter(Boolean).join("\n");
const since = semesterName(FIRST_INSIGHT_SEMESTER).toLowerCase();

function page(key: string, title: string, path: string, text: string): Entry {
	return { key, title, url: `${bifrostOrigin()}${path}`, detail: "Bifrost · oppdatert nå", text };
}

function describeRatings(ratings: readonly number[]) {
	const average = averageRating(ratings);
	if (average === null) return null;
	return `${formatRating(average)} av 5 fra ${formatCount(sum(ratings))} svar`;
}

function describeSales(rows: Revenue["rows"]) {
	if (rows.length === 0) return null;
	const perProduct = [...sumSalesByProduct(rows)]
		.sort(([, a], [, b]) => b.ore - a.ore)
		.map(([name, { ore, quantity }]) => `${name} ${formatNokFromOre(ore)} (${quantity} stk.)`);
	return `Salg uten mva: ${formatNokFromOre(sum(rows, ({ ore }) => ore))}. ${perProduct.join(", ")}`;
}

function describeAttendance(held: Events) {
	const attendance = getAttendance(held);
	if (attendance.rate === null) return "Oppmøte: ikke ført";
	return `Oppmøte: ${formatShare(attendance.rate)} (${formatCount(attendance.attended)} av ${formatCount(attendance.seats)} påmeldte, fra ${attendance.eligible} av ${attendance.held} arrangementer der alt oppmøte er ført)`;
}

function describeDeclines(declines: Revenue["declines"]["semesters"][number]) {
	const reasons = DECLINE_REASONS.filter((reason) => declines.reasons[reason] > 0).map(
		(reason) => `${DECLINE_REASON_LABELS[reason]} ${declines.reasons[reason]}`,
	);
	if (declines.withoutReason > 0) reasons.push(`uten grunn ${declines.withoutReason}`);
	return `Bedrifter som takket nei til tilbud: ${reasons.join(", ")}`;
}

type Figures = { events: Events; students: Students; revenue: Revenue };

function describeSemester(
	semester: InsightSemester,
	running: boolean,
	{ events, students, revenue }: Figures,
) {
	const code = semesterCode(semester);
	const ofSemester = (row: { code: string }) => row.code === code;
	const held = events.filter((event) => inSemester(event, semester));
	const demand = getDemand(held);
	const participation = students.participation.find(ofSemester);
	const feedback = students.feedback.find(ofSemester);
	const ratings = feedback && describeRatings(feedback.ratings);
	const prikker = students.prikker.semesters.find(ofSemester);
	const admissions = sumAdmissions(students.admissions.filter(ofSemester));
	const declines = revenue.declines.semesters.find(ofSemester);
	return joinLines(
		`${semesterName(semester)}${running ? " (så langt)" : ""}:`,
		`Arrangementer holdt: ${held.length}`,
		held.length > 0 &&
			`Påmeldte: ${formatCount(sum(held, ({ registered }) => registered))} på ${formatCount(demand.seats)} plasser, ${formatCount(demand.wanted)} medregnet venteliste`,
		held.length > 0 && describeAttendance(held),
		participation &&
			`Ulike studenter påmeldt: ${formatCount(participation.students)}${participation.first === null ? "" : `, ${formatCount(participation.first)} av dem for første gang`}`,
		ratings && `Studentenes vurdering: ${ratings}`,
		feedback &&
			feedback.workAnswers > 0 &&
			`Kan tenke seg å jobbe i bedriften: ${formatShare(feedback.workYes / feedback.workAnswers)} av ${formatCount(feedback.workAnswers)} svar`,
		prikker &&
			`Prikker: ${formatCount(prikker.prikker)} til ${formatCount(prikker.studentsWithPrikk)} studenter`,
		admissions &&
			`Opptak til Navet: ${formatCount(admissions.applications)} søknader${admissions.accepted === null ? "" : `, ${formatCount(admissions.accepted)} tatt opp`}`,
		describeSales(revenue.rows.filter(ofSemester)),
		declines && describeDeclines(declines),
	);
}

export async function loadStatistics(ctx: ActionCtx): Promise<Entry> {
	const now = hourStart(Date.now());
	const [events, students, revenue] = await Promise.all([
		ctx.runQuery(insight.events, { now }),
		ctx.runQuery(insight.students, { now }),
		ctx.runQuery(insight.revenue, { now }),
	]);
	const { target, confirmedEvents, confirmedListings, confirmedOre } = revenue.budget;
	const latest = latestSemester(now);
	const semesters = insightSemesters(now)
		.reverse()
		.map((semester) =>
			describeSemester(semester, isSemesterRunning(now) && sameSemester(semester, latest), {
				events,
				students,
				revenue,
			}),
		);
	return page(
		"statistics",
		"Innsikt i Bifrost",
		"/insight",
		[
			`Avtalt for neste semester (${semesterName(target)}): ${confirmedEvents} arrangementer og ${confirmedListings} stillingsannonser for ${formatNokFromOre(confirmedOre)} uten mva.`,
			...semesters,
		].join("\n\n"),
	);
}

const atTime = (timestamp: number) =>
	formatOsloDate(timestamp, `${DATE_PATTERNS.numericDate} ${DATE_PATTERNS.time}`);

function describeEvent(event: SemesterEvent) {
	return [
		`${atTime(event.eventStart)}: ${event.title}`,
		event.companyName,
		event.location,
		event.externalEvent
			? "ekstern påmelding"
			: `${event.registeredCount} påmeldte av ${event.participationLimit} plasser`,
		event.waitlistCount > 0 && `${event.waitlistCount} på venteliste`,
		`påmeldingen åpner ${atTime(event.registrationOpens)}`,
		event.leadName && `hovedansvarlig ${event.leadName}`,
		!event.published && "utkast",
	]
		.filter(Boolean)
		.join(", ");
}

export async function loadEvents(ctx: ActionCtx, semester: InsightSemester): Promise<Entry> {
	const events = await ctx.runQuery(api.events.queries.getAll, semester);
	const name = semesterName(semester);
	return page(
		`events-${semesterCode(semester)}`,
		`Arrangementer ${name}`,
		"/events",
		events.map(describeEvent).join("\n") || `Ingen arrangementer i Bifrost for ${name}.`,
	);
}

function describeCompany(stats: CompanyStats) {
	const ratings = describeRatings(stats.ratings);
	return [
		`${stats.company.name}${stats.company.mainSponsor ? " (hovedsponsor)" : ""}`,
		`${stats.events} arrangementer`,
		stats.lastEvent !== null && `sist ${onDay(stats.lastEvent)}`,
		stats.attendance !== null && `oppmøte ${formatShare(stats.attendance)}`,
		ratings && `vurdering ${ratings}`,
		stats.answers > 0 && `${formatShare(stats.yes / stats.answers)} kan tenke seg å jobbe der`,
		stats.listings > 0 && `${stats.listings} stillingsannonser`,
		stats.revenueOre > 0 && `salg ${formatNokFromOre(stats.revenueOre)} uten mva`,
	]
		.filter(Boolean)
		.join(", ");
}

async function loadCompanyStats(ctx: ActionCtx): Promise<CompanyStats[]> {
	const now = hourStart(Date.now());
	const [events, { companies }] = await Promise.all([
		ctx.runQuery(insight.events, { now }),
		ctx.runQuery(insight.companies, { now }),
	]);
	return collectCompanyStats(companies, events, null);
}

export async function loadCompanies(ctx: ActionCtx): Promise<Entry> {
	const stats = await loadCompanyStats(ctx);
	const ranked = stats.sort((a, b) => b.events - a.events || b.revenueOre - a.revenueOre);
	const left = ranked.length - MAX_COMPANIES;
	return page(
		"companies",
		"Bedrifter i Innsikt",
		"/insight",
		joinLines(
			`Siden ${since}, flest arrangementer først:`,
			...ranked.slice(0, MAX_COMPANIES).map(describeCompany),
			left > 0 && `Og ${left} bedrifter til.`,
		),
	);
}

const HISTORY_FOR_ALL_INTERNALS = /^(?:event|listing|order|report)-/;

export async function loadCompany(ctx: ActionCtx, name: string): Promise<Entry[]> {
	const [found, stats] = await Promise.all([
		ctx.runQuery(api.companies.queries.searchByName, { searchQuery: name }),
		loadCompanyStats(ctx),
	]);
	return await Promise.all(
		found.slice(0, MAX_MATCHES).map(async (company) => {
			const history = await ctx.runQuery(api.companies.history.getHistory, {
				companyId: company._id,
			});
			const own = stats.find((entry) => entry.company.companyId === company._id);
			const entries = history
				.filter(({ id }) => HISTORY_FOR_ALL_INTERNALS.test(id))
				.slice(0, MAX_HISTORY)
				.map(({ at, label, detail }) => `${onDay(at)}: ${label}${detail ? ` (${detail})` : ""}`);
			return page(
				`company-${company._id}`,
				company.name,
				"/insight",
				joinLines(
					own ? `Siden ${since}: ${describeCompany(own)}` : `Ingen arrangementer siden ${since}.`,
					entries.length > 0 && "Historikk, nyeste først:",
					...entries,
				),
			);
		}),
	);
}

export async function loadFeedback(
	ctx: ActionCtx,
	{ about, ...semester }: InsightSemester & { about: string },
): Promise<Entry[]> {
	const events = await ctx.runQuery(api.events.queries.getAll, semester);
	const matches = events
		.filter(({ title, companyName }) => matchesSearch([title, companyName], about))
		.slice(0, MAX_MATCHED_EVENTS);
	const entries = await Promise.all(
		matches.map(async (event) => {
			const result = await ctx.runQuery(api.feedback.reports.queries.getEventReport, {
				eventId: event._id,
			});
			if (!result?.enabled || !result.report || result.report.status === "building") return null;
			const { questions, totalResponses } = result.report;
			return page(
				`feedback-${event._id}`,
				`Tilbakemeldinger på ${event.title}`,
				`/events/${event._id}/report`,
				joinLines(
					`${event.companyName}, ${onDay(event.eventStart)}. ${totalResponses} svar.`,
					...questions
						.filter(({ buckets }) => buckets.length > 0)
						.map(
							({ label, buckets }) =>
								`${label}: ${buckets.map((bucket) => `«${bucket.label}» ${bucket.count}`).join(", ")}`,
						),
				),
			);
		}),
	);
	return entries.filter((entry) => entry !== null);
}

export async function loadJobListings(ctx: ActionCtx): Promise<Entry> {
	const listings = await ctx.runQuery(api.jobListings.queries.getAll, { n: MAX_LISTINGS });
	const now = Date.now();
	const state = (listing: { published: boolean; deadline: number }) => {
		if (!listing.published) return "ikke publisert";
		return listing.deadline >= now ? "aktiv" : "utløpt";
	};
	return page(
		"job-listings",
		"Stillingsannonser",
		"/job-listings",
		listings
			.map(
				(listing) =>
					`${listing.title}, ${listing.companyName}, ${listing.type}, frist ${onDay(listing.deadline)} (${state(listing)})`,
			)
			.join("\n") || "Ingen stillingsannonser i Bifrost.",
	);
}

const PERIOD_LABELS = { draft: "ikke åpnet", open: "åpen", closed: "stengt" };

export async function loadSemesterPlan(ctx: ActionCtx, wanted: InsightSemester): Promise<Entry> {
	const semesters = await ctx.runQuery(api.semesterPlanning.semesters.queries.list, {});
	const name = semesterName(wanted);
	const found = semesters.find(
		({ year, term }) => year === wanted.year && term === TERM_BY_SEMESTER[wanted.semester],
	);
	const show = (text: string) =>
		page(`plan-${semesterCode(wanted)}`, `Semesterplan ${name}`, "/semesterplan", text);
	if (!found) return show(`Ingen semesterplan i Bifrost for ${name}.`);
	const semesterId = found._id;
	const [{ semester, dates }, events] = await Promise.all([
		ctx.runQuery(api.semesterPlanning.semesters.queries.get, { semesterId }),
		ctx.runQuery(api.semesterPlanning.planEvents.queries.listForSemester, { semesterId }),
	]);
	const deadline = semester.applicationDeadline;
	return show(
		joinLines(
			`Søknadsperioden for bedrifter: ${PERIOD_LABELS[semester.status]}${deadline ? `, søknadsfrist ${formatDay(deadline, "numeric")}` : ""}`,
			semester.planFinalizedAt !== undefined &&
				`Planen ble ferdigstilt ${onDay(semester.planFinalizedAt)}`,
			dates.length > 0 && "Datoer for arrangementer:",
			...dates.map(
				({ date, closedLabel }) =>
					`${formatDay(date, "numeric")}: ${closedLabel === undefined ? "åpen for bedrifter" : `stengt, ${closedLabel}`}`,
			),
			events.length > 0 && "Arrangementer i planen:",
			...events.map(
				(event) =>
					`${formatDay(event.date, "numeric")}: ${event.title}, ${event.companyName}${event.published ? "" : " (utkast)"}`,
			),
		),
	);
}

export async function loadOrganization(ctx: ActionCtx): Promise<Entry> {
	const text = await ctx.runQuery(internal.assistant.library.organization, {});
	return page("organization", "Organisasjonen i Bifrost", "/organization", text);
}

function describeProduct(product: Doc<"products">) {
	return joinLines(
		`${product.name} (${PRODUCT_CATEGORY_LABELS[product.category]})`,
		product.shortDescription,
		`Pris uten mva: ${product.unitPriceOre === undefined ? NO_FIXED_PRICE_LABEL : formatNokFromOre(product.unitPriceOre)}`,
		product.startupPriceOre !== undefined &&
			`Oppstartsbedrifter: ${formatNokFromOre(product.startupPriceOre)}`,
		...(product.volumeTiers ?? []).map(formatVolumeTier),
		product.maxStudents !== undefined && `Høyst ${product.maxStudents} studenter`,
	);
}

export async function loadProducts(ctx: ActionCtx): Promise<Entry> {
	const products = await ctx.runQuery(api.products.queries.listActive, {});
	const text = products.map(describeProduct).join("\n\n");
	return {
		...page("products", "Produkter og priser", "", text),
		url: `${midgardOrigin()}/companies`,
	};
}
