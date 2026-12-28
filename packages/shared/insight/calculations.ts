import { TZDate } from "@date-fns/tz";
import { getISODay } from "date-fns";
import { DAY_MS, eventSemesterRange, hoursBetween, OSLO_TIME_ZONE } from "../time";
import { GOT_SEAT_LABELS, LEAD_LABELS, REMINDER_LABELS, type ReminderFacts } from "./seats";
import {
	type InsightSemester,
	insightSemester,
	nextSemester,
	REGISTRATION_LOG_FROM,
	sameDateLastYear,
	sameSemester,
	semesterCode,
	semesterOrder,
	weekInSemester,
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
	product: string | null;
	companyId: string;
	companyName: string;
	companyFirstStart: number;
	food: string | null;
	lead: number[];
	gotSeat: number[];
	reminder: ReminderFacts | null;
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

export function ratio(part: number, whole: number) {
	return whole > 0 ? part / whole : null;
}

function sum<T>(items: readonly T[], pick: (item: T) => number) {
	return items.reduce((total, item) => total + pick(item), 0);
}

export function eventSemester(event: Pick<InsightEvent, "start">) {
	return insightSemester(event.start);
}

export function semesterStarts(events: readonly InsightEvent[]) {
	const starts = new Map<string, number>();
	for (const event of events) {
		const semester = eventSemester(event);
		if (!semester) continue;
		const code = semesterCode(semester);
		starts.set(code, Math.min(starts.get(code) ?? event.start, event.start));
	}
	return starts;
}

export function inSemester(event: InsightEvent, semester: InsightSemester) {
	const own = eventSemester(event);
	return own !== null && sameSemester(own, semester);
}

export function eventsInScope(events: readonly InsightEvent[], scope: InsightSemester | "all") {
	return scope === "all" ? [...events] : events.filter((event) => inSemester(event, scope));
}

export function weekBucket(event: InsightEvent, starts: ReadonlyMap<string, number>) {
	const semester = eventSemester(event);
	const semesterStart = semester ? starts.get(semesterCode(semester)) : undefined;
	if (semesterStart === undefined) return null;
	const week = weekInSemester(event.start, semesterStart);
	if (week <= 5) return 0;
	if (week <= 10) return 1;
	if (week <= 14) return 2;
	return 3;
}

export function weekdayBucket(event: Pick<InsightEvent, "start">) {
	return getISODay(new TZDate(event.start, OSLO_TIME_ZONE)) - 1;
}

export function sizeBucket(limit: number) {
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
		rate: ratio(attended, seats),
		attended,
		eligible: eligible.length,
		held: events.length,
		seats,
	};
}

export function getDemand(events: readonly InsightEvent[]) {
	const seats = sum(events, (event) => event.limit);
	const registered = sum(events, (event) => event.registered);
	const wanted = registered + sum(events, (event) => event.waitlist + event.pending);
	return {
		demand: ratio(wanted, seats),
		wanted,
		fill: ratio(registered, seats),
		seats,
		events: events.length,
	};
}

export function getCapacity(events: readonly InsightEvent[]) {
	return {
		unused: sum(events, (event) => Math.max(0, event.limit - event.registered)),
		queue: sum(events, (event) => event.waitlist + event.pending),
		events: events.length,
	};
}

export type SemesterPoint<T> = { semester: InsightSemester; open: boolean; value: T };

export function valuesPerSemester<T>(
	events: readonly InsightEvent[],
	semesters: readonly InsightSemester[],
	compute: (events: InsightEvent[]) => T,
): SemesterPoint<T>[] {
	const open = semesters.at(-1);
	return semesters.map((semester) => ({
		semester,
		open: open !== undefined && sameSemester(semester, open),
		value: compute(events.filter((event) => inSemester(event, semester))),
	}));
}

export function lastYearValue<T>(
	events: readonly InsightEvent[],
	now: number,
	compute: (events: InsightEvent[]) => T,
) {
	const cutoff = sameDateLastYear(now);
	const semester = insightSemester(cutoff);
	if (!semester) return null;
	return {
		semester,
		value: compute(events.filter((event) => inSemester(event, semester) && event.start <= cutoff)),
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

function attendanceMeasure(group: InsightEvent[]) {
	const { attended, seats } = getAttendance(group);
	return { attended, seats };
}

function demandMeasure(group: InsightEvent[]) {
	const { wanted, seats } = getDemand(group);
	return { wanted, seats };
}

export function attendanceByEventBucket(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): AttendanceRow[] {
	return poolRows(events.filter(isEligible), labels, bucketIndex, attendanceMeasure);
}

export function demandByEventBucket(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): DemandRow[] {
	return poolRows(events, labels, bucketIndex, demandMeasure);
}

export function productBuckets(events: readonly InsightEvent[]) {
	const names = [...new Set(events.map((event) => event.product ?? "Ukjent produkt"))].sort(
		(a, b) => a.localeCompare(b, "nb"),
	);
	return {
		labels: names,
		bucketIndex: (event: InsightEvent) => names.indexOf(event.product ?? "Ukjent produkt"),
	};
}

export function foodBuckets(events: readonly InsightEvent[]) {
	const names = [...new Set(events.map((event) => event.food ?? UNKNOWN_FOOD))].sort((a, b) => {
		if (a === UNKNOWN_FOOD) return 1;
		if (b === UNKNOWN_FOOD) return -1;
		return a.localeCompare(b, "nb");
	});
	return {
		labels: names,
		bucketIndex: (event: InsightEvent) => names.indexOf(event.food ?? UNKNOWN_FOOD),
	};
}

export function companyKind(event: InsightEvent) {
	const semester = eventSemester(event);
	if (!semester) return 1;
	return event.companyFirstStart < eventSemesterRange(semester.semester, semester.year).start
		? 0
		: 1;
}

export function seatBars(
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

export function leadBars(events: readonly InsightEvent[]) {
	return seatBars(events, "lead", LEAD_LABELS);
}

export function gotSeatBars(events: readonly InsightEvent[]) {
	return seatBars(events, "gotSeat", GOT_SEAT_LABELS);
}

export function reminderBars(events: readonly InsightEvent[]): AttendanceRow[] {
	const eligible = events.filter((event) => isEligible(event) && event.reminder);
	return REMINDER_LABELS.flatMap((label, group) => {
		const rows = eligible.filter((event) => event.reminder?.group === group);
		const held = sum(rows, (event) => event.reminder?.held ?? 0);
		if (held === 0) return [];
		const kept = sum(rows, (event) => event.reminder?.kept ?? 0);
		const attended = sum(rows, (event) => event.reminder?.attended ?? 0);
		return [{ label, seats: held, attended, cancelled: held - kept, events: rows.length }];
	});
}

export function filterProduct(events: readonly InsightEvent[], product: string | null) {
	return product
		? events.filter((event) => (event.product ?? "Ukjent produkt") === product)
		: [...events];
}

function hasUnregistrationLog(event: InsightEvent) {
	return event.start >= REGISTRATION_LOG_FROM + DAY_MS;
}

function hasFillLog(event: InsightEvent) {
	return event.opensAt >= REGISTRATION_LOG_FROM;
}

export function getOutcome(events: readonly InsightEvent[]) {
	const eligible = events.filter(isEligible);
	const logged = eligible.filter(hasUnregistrationLog);
	const measured = logged.length > 0 ? logged : eligible;
	const late = sum(measured, (event) => event.late);
	const lateUnregistered = sum(logged, (event) => event.lateUnregistrations);
	return {
		seats: sum(measured, (event) => event.registered) + lateUnregistered,
		onTime: sum(measured, (event) => event.showedUp) - late,
		late,
		noShows: sum(measured, (event) => event.noShows),
		lateUnregistered,
		unregistrationsKnown: logged.length > 0,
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

function hoursToFull(event: InsightEvent) {
	if (event.filledAt === null) return null;
	return Math.max(0, hoursBetween(event.opensAt, event.filledAt));
}

export function getFillTime(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const hours = measured.flatMap((event) => {
		const value = hoursToFull(event);
		return value === null ? [] : [value];
	});
	return {
		median: computeMedian(hours),
		filled: hours.length,
		events: measured.length,
		share: ratio(hours.length, measured.length),
	};
}

export function fillTimeBars(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): BarRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter(
			(event) => hasFillLog(event) && bucketIndex(event) === index && hoursToFull(event) !== null,
		);
		const median = computeMedian(group.flatMap((event) => hoursToFull(event) ?? []));
		if (median === null) return [];
		return [
			{ label, value: median, seats: sum(group, (event) => event.limit), events: group.length },
		];
	});
}

export function listOffers(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const at = (index: number) => sum(measured, (event) => event.offers[index] ?? 0);
	return { accepted: at(0), expired: at(1), declined: at(2), events: measured.length };
}

export function getComeback(
	events: readonly InsightEvent[],
	semester: InsightSemester,
	open: InsightSemester,
) {
	const following = nextSemester(semester);
	if (semesterOrder(following) >= semesterOrder(open)) return null;
	const collectCompanies = (target: InsightSemester) =>
		new Set(events.filter((event) => inSemester(event, target)).map((event) => event.companyId));
	const own = collectCompanies(semester);
	if (own.size === 0) return null;
	const next = collectCompanies(following);
	const afterNext = nextSemester(following);
	const yearLater =
		semesterOrder(afterNext) >= semesterOrder(open) ? null : collectCompanies(afterNext);
	return {
		companies: own.size,
		returned: [...own].filter((companyId) => next.has(companyId)).length,
		returnedWithinYear: yearLater
			? [...own].filter((companyId) => next.has(companyId) || yearLater.has(companyId)).length
			: null,
	};
}
