import { TZDate } from "@date-fns/tz";
import { getISODay } from "date-fns";
import {
	type CalendarSemester,
	calculateHourSpan,
	DAY_MS,
	formatSemesterCode,
	getEventSemesterRange,
	OSLO_TIME_ZONE,
} from "../time";
import { sum } from "../utils/list";
import {
	LEAD_LABELS,
	REMINDER_LABELS,
	type ReminderCounts,
	SEAT_ACQUISITION_LABELS,
} from "./seats";
import {
	calculateSemesterWeek,
	getInsightSemester,
	getNextSemester,
	getSameDateLastYear,
	getSemesterOrder,
	isSameSemester,
	REGISTRATION_LOG_START,
} from "./semesters";

export type InsightEvent = {
	id: string;
	start: number;
	limit: number;
	registered: number;
	waitlist: number;
	pending: number;
	showedUp: number;
	fullyRecorded: boolean;
	turnoutKnown: boolean;
	isArchived: boolean;
	product: string | null;
	companyId: string;
	companyName: string;
	companyFirstStart: number;
	food: string | null;
	lead: number[];
	gotSeat: number[];
	reminder: ReminderCounts | null;
	late: number;
	noShows: number;
	lateUnregistrations: number;
	filledAt: number | null;
	opensAt: number;
	offers: number[];
};

export type BarRow = {
	label: string;
	value: number | null;
	seats: number | null;
	events: number;
};

export type AttendanceRow = {
	label: string;
	seats: number;
	attended: number;
	cancelled?: number;
	events: number;
};

export type DemandRow = {
	label: string;
	seats: number;
	wanted: number;
	events: number;
};

export const OUTCOME_LABELS = [
	"Kom",
	"Kom for sent",
	"Kom ikke",
	"Meldte seg av siste døgn",
] as const;
export const OFFER_LABELS = ["Takket ja", "Svarte ikke", "Takket nei"] as const;
export const WEEK_LABELS = ["Uke 1 til 5", "Uke 6 til 10", "Uke 11 til 14", "Uke 15 og senere"];
export const WEEKDAY_LABELS = [
	"Mandag",
	"Tirsdag",
	"Onsdag",
	"Torsdag",
	"Fredag",
	"Lørdag",
	"Søndag",
];
export const SIZE_LABELS = ["Opptil 40 plasser", "41 til 70 plasser", "Over 70 plasser"];
export const COMPANY_KIND_LABELS = ["Har vært her før", "Første gang"];
export const UNKNOWN_FOOD = "Ukjent mat";

export function calculateRatio(part: number, whole: number) {
	return whole > 0 ? part / whole : null;
}

export function deriveEventSemester(event: Pick<InsightEvent, "start">) {
	return getInsightSemester(event.start);
}

export function collectSemesterStarts(events: readonly InsightEvent[]) {
	const starts = new Map<string, number>();
	for (const event of events) {
		const semester = deriveEventSemester(event);
		if (!semester) continue;
		const code = formatSemesterCode(semester);
		starts.set(code, Math.min(starts.get(code) ?? event.start, event.start));
	}
	return starts;
}

export function isSemesterEvent(event: InsightEvent, semester: CalendarSemester) {
	const actualSemester = deriveEventSemester(event);
	return actualSemester !== null && isSameSemester(actualSemester, semester);
}

export function filterScopeEvents(
	events: readonly InsightEvent[],
	scope: CalendarSemester | "all",
) {
	return scope === "all" ? [...events] : events.filter((event) => isSemesterEvent(event, scope));
}

export function getWeekBucket(event: InsightEvent, starts: ReadonlyMap<string, number>) {
	const semester = deriveEventSemester(event);
	const semesterStart = semester ? starts.get(formatSemesterCode(semester)) : undefined;
	if (semesterStart === undefined) return null;
	const week = calculateSemesterWeek(event.start, semesterStart);
	if (week <= 5) return 0;
	if (week <= 10) return 1;
	if (week <= 14) return 2;
	return 3;
}

export function getWeekdayBucket(event: Pick<InsightEvent, "start">) {
	return getISODay(new TZDate(event.start, OSLO_TIME_ZONE)) - 1;
}

export function getSizeBucket(limit: number) {
	if (limit <= 40) return 0;
	return limit <= 70 ? 1 : 2;
}

export function isEligible(event: InsightEvent) {
	return event.fullyRecorded && event.registered > 0;
}

export function getAttendance(events: readonly InsightEvent[]) {
	const eligible = events.filter(isEligible);
	const seats = sum(eligible, (event) => event.registered);
	const attended = sum(eligible, (event) => event.showedUp);
	return {
		rate: calculateRatio(attended, seats),
		attended,
		eligible: eligible.length,
		held: events.length,
		seats,
	};
}

export function getAverageTurnout(events: readonly InsightEvent[]) {
	const measuredEvents = events.filter((event) => event.turnoutKnown);
	return {
		average: calculateRatio(
			sum(measuredEvents, (event) => event.showedUp),
			measuredEvents.length,
		),
		measuredCount: measuredEvents.length,
		heldCount: events.length,
	};
}

export const filterRegisteredEvents = (events: readonly InsightEvent[]) =>
	events.filter((event) => !event.isArchived);

export function getDemand(heldEvents: readonly InsightEvent[]) {
	const events = filterRegisteredEvents(heldEvents);
	const seats = sum(events, (event) => event.limit);
	const registered = sum(events, (event) => event.registered);
	const demandedSeats = registered + sum(events, (event) => event.waitlist + event.pending);
	return {
		demand: calculateRatio(demandedSeats, seats),
		wanted: demandedSeats,
		fill: calculateRatio(registered, seats),
		seats,
		events: events.length,
	};
}

export function getCapacity(heldEvents: readonly InsightEvent[]) {
	const events = filterRegisteredEvents(heldEvents);
	return {
		unused: sum(events, (event) => Math.max(0, event.limit - event.registered)),
		queue: sum(events, (event) => event.waitlist + event.pending),
		events: events.length,
	};
}

export type SemesterPoint<T> = { semester: CalendarSemester; open: boolean; value: T };

export function calculateSemesterValues<T>(
	events: readonly InsightEvent[],
	semesters: readonly CalendarSemester[],
	compute: (events: InsightEvent[]) => T,
): SemesterPoint<T>[] {
	const openSemester = semesters.at(-1);
	return semesters.map((semester) => ({
		semester,
		open: openSemester !== undefined && isSameSemester(semester, openSemester),
		value: compute(events.filter((event) => isSemesterEvent(event, semester))),
	}));
}

export function calculateLastYearValue<T>(
	events: readonly InsightEvent[],
	now: number,
	compute: (events: InsightEvent[]) => T,
) {
	const cutoff = getSameDateLastYear(now);
	const semester = getInsightSemester(cutoff);
	if (!semester) return null;
	return {
		semester,
		value: compute(
			events.filter((event) => isSemesterEvent(event, semester) && event.start <= cutoff),
		),
	};
}

function poolRows<T>(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
	measure: (events: InsightEvent[]) => T,
) {
	return labels.flatMap((label, index) => {
		const group = events.filter((event) => bucketIndex(event) === index);
		if (group.length === 0) return [];
		return [{ label, events: group.length, ...measure(group) }];
	});
}

function calculateAttendanceMeasure(group: InsightEvent[]) {
	const { attended, seats } = getAttendance(group);
	return { attended, seats };
}

function calculateDemandMeasure(group: InsightEvent[]) {
	const { wanted, seats } = getDemand(group);
	return { wanted, seats };
}

export function poolAttendanceByBucket(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): AttendanceRow[] {
	return poolRows(events.filter(isEligible), labels, bucketIndex, calculateAttendanceMeasure);
}

export function calculateBucketDemand(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): DemandRow[] {
	return poolRows(filterRegisteredEvents(events), labels, bucketIndex, calculateDemandMeasure);
}

export type EventBuckets = Readonly<{
	labels: readonly string[];
	bucketIndex: (event: InsightEvent) => number | null;
}>;

export const WEEKDAY_BUCKETS: EventBuckets = {
	labels: WEEKDAY_LABELS,
	bucketIndex: getWeekdayBucket,
};

export const SIZE_BUCKETS: EventBuckets = {
	labels: SIZE_LABELS,
	bucketIndex: ({ limit }) => (limit > 0 ? getSizeBucket(limit) : null),
};

export function buildWeekBuckets(events: readonly InsightEvent[]): EventBuckets {
	const starts = collectSemesterStarts(events);
	return { labels: WEEK_LABELS, bucketIndex: (event) => getWeekBucket(event, starts) };
}

export function buildCompanyBuckets(events: readonly InsightEvent[]): EventBuckets {
	const names = new Map(events.map(({ companyId, companyName }) => [companyId, companyName]));
	const companies = [...names].sort(([, a], [, b]) => a.localeCompare(b, "nb"));
	const indexes = new Map(companies.map(([companyId], index) => [companyId, index]));
	return {
		labels: companies.map(([, name], index) => {
			const repeats = companies.slice(0, index).filter(([, other]) => other === name).length;
			return repeats > 0 ? `${name} (${repeats + 1})` : name;
		}),
		bucketIndex: ({ companyId }) => indexes.get(companyId) ?? null,
	};
}

export function buildProductBuckets(events: readonly InsightEvent[]) {
	const registeredEvents = filterRegisteredEvents(events);
	const names = [
		...new Set(registeredEvents.map((event) => event.product ?? "Ukjent produkt")),
	].sort((a, b) => a.localeCompare(b, "nb"));
	return {
		labels: names,
		bucketIndex: (event: InsightEvent) =>
			event.isArchived ? null : names.indexOf(event.product ?? "Ukjent produkt"),
	};
}

export function buildFoodBuckets(events: readonly InsightEvent[]) {
	const registeredEvents = filterRegisteredEvents(events);
	const names = [...new Set(registeredEvents.map((event) => event.food ?? UNKNOWN_FOOD))].sort(
		(a, b) => {
			if (a === UNKNOWN_FOOD) return 1;
			if (b === UNKNOWN_FOOD) return -1;
			return a.localeCompare(b, "nb");
		},
	);
	return {
		labels: names,
		bucketIndex: (event: InsightEvent) =>
			event.isArchived ? null : names.indexOf(event.food ?? UNKNOWN_FOOD),
	};
}

export function getCompanyKind(event: InsightEvent) {
	const semester = deriveEventSemester(event);
	if (!semester) return 1;
	return event.companyFirstStart < getEventSemesterRange(semester.semester, semester.year).start
		? 0
		: 1;
}

export const COMPANY_KIND_BUCKETS: EventBuckets = {
	labels: COMPANY_KIND_LABELS,
	bucketIndex: getCompanyKind,
};

export function buildSeatBars(
	events: readonly InsightEvent[],
	field: "lead" | "gotSeat",
	labels: readonly string[],
): AttendanceRow[] {
	const eligible = events.filter(isEligible);
	return labels.flatMap((label, index) => {
		const rows = eligible.filter((event) => (event[field][index * 2] ?? 0) > 0);
		const seats = sum(rows, (event) => event[field][index * 2] ?? 0);
		if (seats === 0) return [];
		const attended = sum(rows, (event) => event[field][index * 2 + 1] ?? 0);
		return [{ label, seats, attended, events: rows.length }];
	});
}

export function buildLeadBars(events: readonly InsightEvent[]) {
	return buildSeatBars(events, "lead", LEAD_LABELS);
}

export function buildSeatAcquisitionBars(events: readonly InsightEvent[]) {
	return buildSeatBars(events, "gotSeat", SEAT_ACQUISITION_LABELS);
}

export function buildReminderBars(events: readonly InsightEvent[]): AttendanceRow[] {
	const eligible = events.filter((event) => isEligible(event) && event.reminder);
	return REMINDER_LABELS.flatMap((label, group) => {
		const rows = eligible.filter((event) => event.reminder?.group === group);
		const heldSeats = sum(rows, (event) => event.reminder?.held ?? 0);
		if (heldSeats === 0) return [];
		const keptSeats = sum(rows, (event) => event.reminder?.kept ?? 0);
		const attended = sum(rows, (event) => event.reminder?.attended ?? 0);
		return [
			{ label, seats: heldSeats, attended, cancelled: heldSeats - keptSeats, events: rows.length },
		];
	});
}

export function filterProduct(events: readonly InsightEvent[], product: string | null) {
	return product
		? events.filter((event) => (event.product ?? "Ukjent produkt") === product)
		: [...events];
}

export function hasUnregistrationLog(event: InsightEvent) {
	return event.start >= REGISTRATION_LOG_START + DAY_MS;
}

export function hasFillLog(event: InsightEvent) {
	return event.opensAt >= REGISTRATION_LOG_START;
}

export function getOutcome(events: readonly InsightEvent[]) {
	const eligible = events.filter(isEligible);
	const logged = eligible.filter(hasUnregistrationLog);
	const measured = logged.length > 0 ? logged : eligible;
	const late = sum(measured, (event) => event.late);
	const registeredEvents = filterRegisteredEvents(measured);
	const lateUnregistered = sum(logged, (event) => event.lateUnregistrations);
	return {
		seats: sum(measured, (event) => event.registered) + lateUnregistered,
		onTime: sum(measured, (event) => event.showedUp) - late,
		late,
		noShows: sum(measured, (event) => event.noShows),
		lateUnregistered,
		unregistrationsKnown: logged.length > 0,
		latenessKnown: registeredEvents.length > 0,
		eligible: measured.length,
		held: events.length,
	};
}

export function computeMedian(values: readonly number[]) {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	if (sorted.length % 2 === 1) return sorted[middle] ?? null;
	return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function calculateFillHours(event: InsightEvent) {
	if (event.filledAt === null) return null;
	return Math.max(0, calculateHourSpan(event.opensAt, event.filledAt));
}

export function getFillTime(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const hours = measured.flatMap((event) => {
		const value = calculateFillHours(event);
		return value === null ? [] : [value];
	});
	return {
		median: computeMedian(hours),
		filled: hours.length,
		events: measured.length,
		share: calculateRatio(hours.length, measured.length),
	};
}

export function buildFillTimeBars(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): BarRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter(
			(event) =>
				hasFillLog(event) && bucketIndex(event) === index && calculateFillHours(event) !== null,
		);
		const median = computeMedian(group.flatMap((event) => calculateFillHours(event) ?? []));
		if (median === null) return [];
		return [
			{ label, value: median, seats: sum(group, (event) => event.limit), events: group.length },
		];
	});
}

export function listOffers(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const sumOffers = (index: number) => sum(measured, (event) => event.offers[index] ?? 0);
	return {
		accepted: sumOffers(0),
		expired: sumOffers(1),
		declined: sumOffers(2),
		events: measured.length,
	};
}

export function calculateReturnRates(
	events: readonly InsightEvent[],
	semester: CalendarSemester,
	openSemester: CalendarSemester,
) {
	const nextSemester = getNextSemester(semester);
	if (getSemesterOrder(nextSemester) >= getSemesterOrder(openSemester)) return null;
	const collectCompanies = (target: CalendarSemester) =>
		new Set(
			events.filter((event) => isSemesterEvent(event, target)).map((event) => event.companyId),
		);
	const semesterCompanies = collectCompanies(semester);
	const nextCompanies = collectCompanies(nextSemester);
	if (semesterCompanies.size === 0 || nextCompanies.size === 0) return null;
	const laterSemester = getNextSemester(nextSemester);
	const laterCompanies = collectCompanies(laterSemester);
	const isYearMeasured =
		getSemesterOrder(laterSemester) < getSemesterOrder(openSemester) && laterCompanies.size > 0;
	return {
		companies: semesterCompanies.size,
		returned: [...semesterCompanies].filter((companyId) => nextCompanies.has(companyId)).length,
		returnedWithinYear: isYearMeasured
			? [...semesterCompanies].filter(
					(companyId) => nextCompanies.has(companyId) || laterCompanies.has(companyId),
				).length
			: null,
	};
}
