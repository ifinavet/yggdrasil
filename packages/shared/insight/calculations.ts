import { DAY_MS, eventSemesterRange, hoursBetween } from "../time";
import { GOT_SEAT_LABELS, LEAD_LABELS, REMINDER_LABELS, type ReminderFacts } from "./seats";
import {
	type InsightSemester,
	insightSemesterOf,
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
	cancelled?: number | null;
};

export const OUTCOME_LABELS = [
	"Oppmøtt",
	"Møtt sent",
	"Ikke møtt",
	"Meldte seg av siste døgn",
] as const;
export const OFFER_LABELS = ["Takket ja", "Utløpt", "Avslått"] as const;
export const WEEK_LABELS = ["Uke 1 til 5", "Uke 6 til 10", "Uke 11 til 14", "Uke 15 og senere"];
export const SIZE_LABELS = ["Opptil 40 plasser", "41 til 70 plasser", "Over 70 plasser"];
export const COMPANY_KIND_LABELS = ["Har hatt arrangement før", "Første arrangement"];
export const UNKNOWN_FOOD = "Ukjent mat";

export function ratio(part: number, whole: number) {
	return whole > 0 ? part / whole : null;
}

function sum<T>(items: readonly T[], pick: (item: T) => number) {
	return items.reduce((total, item) => total + pick(item), 0);
}

export function semesterOfEvent(event: Pick<InsightEvent, "start">) {
	return insightSemesterOf(event.start);
}

export function semesterStartsOf(events: readonly InsightEvent[]) {
	const starts = new Map<string, number>();
	for (const event of events) {
		const semester = semesterOfEvent(event);
		if (!semester) continue;
		const code = semesterCode(semester);
		starts.set(code, Math.min(starts.get(code) ?? event.start, event.start));
	}
	return starts;
}

export function inSemester(event: InsightEvent, semester: InsightSemester) {
	const own = semesterOfEvent(event);
	return own !== null && sameSemester(own, semester);
}

export function eventsInScope(events: readonly InsightEvent[], scope: InsightSemester | "all") {
	return scope === "all" ? [...events] : events.filter((event) => inSemester(event, scope));
}

export function weekBucketOf(event: InsightEvent, starts: ReadonlyMap<string, number>) {
	const semester = semesterOfEvent(event);
	const semesterStart = semester ? starts.get(semesterCode(semester)) : undefined;
	if (semesterStart === undefined) return null;
	const week = weekInSemester(event.start, semesterStart);
	if (week <= 5) return 0;
	if (week <= 10) return 1;
	if (week <= 14) return 2;
	return 3;
}

export function sizeBucketOf(limit: number) {
	if (limit <= 40) return 0;
	return limit <= 70 ? 1 : 2;
}

export function isEligible(event: InsightEvent) {
	return event.fullyRecorded && event.registered > 0;
}

export function attendanceOf(events: readonly InsightEvent[]) {
	const eligible = events.filter(isEligible);
	const seats = sum(eligible, (event) => event.registered);
	return {
		rate: ratio(
			sum(eligible, (event) => event.showedUp),
			seats,
		),
		eligible: eligible.length,
		held: events.length,
		seats,
	};
}

export function demandOf(events: readonly InsightEvent[]) {
	const seats = sum(events, (event) => event.limit);
	const registered = sum(events, (event) => event.registered);
	const wanted = registered + sum(events, (event) => event.waitlist + event.pending);
	return {
		demand: ratio(wanted, seats),
		fill: ratio(registered, seats),
		seats,
		events: events.length,
	};
}

export function capacityOf(events: readonly InsightEvent[]) {
	return {
		unused: sum(events, (event) => Math.max(0, event.limit - event.registered)),
		queue: sum(events, (event) => event.waitlist + event.pending),
		events: events.length,
	};
}

export type SemesterPoint<T> = { semester: InsightSemester; open: boolean; value: T };

export function semesterPoints<T>(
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
	const semester = insightSemesterOf(cutoff);
	if (!semester) return null;
	return {
		semester,
		value: compute(events.filter((event) => inSemester(event, semester) && event.start <= cutoff)),
	};
}

function pooledBars(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketOf: (event: InsightEvent) => number | null,
	measure: (events: InsightEvent[]) => { value: number | null; seats: number | null },
): BarRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter((event) => bucketOf(event) === index);
		if (group.length === 0) return [];
		return [{ label, events: group.length, ...measure(group) }];
	});
}

function attendanceMeasure(group: InsightEvent[]) {
	const { rate, seats } = attendanceOf(group);
	return { value: rate, seats };
}

function demandMeasure(group: InsightEvent[]) {
	return { value: demandOf(group).demand, seats: null };
}

export function attendanceByEventBucket(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketOf: (event: InsightEvent) => number | null,
) {
	return pooledBars(events.filter(isEligible), labels, bucketOf, attendanceMeasure);
}

export function demandByEventBucket(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketOf: (event: InsightEvent) => number | null,
) {
	return pooledBars(events, labels, bucketOf, demandMeasure);
}

export function productBuckets(events: readonly InsightEvent[]) {
	const names = [...new Set(events.map((event) => event.product ?? "Ukjent produkt"))].sort(
		(a, b) => a.localeCompare(b, "nb"),
	);
	return {
		labels: names,
		bucketOf: (event: InsightEvent) => names.indexOf(event.product ?? "Ukjent produkt"),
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
		bucketOf: (event: InsightEvent) => names.indexOf(event.food ?? UNKNOWN_FOOD),
	};
}

export function companyKindOf(event: InsightEvent) {
	const semester = semesterOfEvent(event);
	if (!semester) return 1;
	return event.companyFirstStart < eventSemesterRange(semester.semester, semester.year).start
		? 0
		: 1;
}

export function seatBars(
	events: readonly InsightEvent[],
	field: "lead" | "gotSeat",
	labels: readonly string[],
): BarRow[] {
	const eligible = events.filter(isEligible);
	return labels.flatMap((label, index) => {
		const rows = eligible.filter((event) => (event[field][index * 2] ?? 0) > 0);
		const seats = sum(rows, (event) => event[field][index * 2] ?? 0);
		if (seats === 0) return [];
		const attended = sum(rows, (event) => event[field][index * 2 + 1] ?? 0);
		return [{ label, value: ratio(attended, seats), seats, events: rows.length }];
	});
}

export function leadBars(events: readonly InsightEvent[]) {
	return seatBars(events, "lead", LEAD_LABELS);
}

export function gotSeatBars(events: readonly InsightEvent[]) {
	return seatBars(events, "gotSeat", GOT_SEAT_LABELS);
}

export function reminderBars(events: readonly InsightEvent[]): BarRow[] {
	const eligible = events.filter((event) => isEligible(event) && event.reminder);
	return REMINDER_LABELS.flatMap((label, group) => {
		const rows = eligible.filter((event) => event.reminder?.group === group);
		const held = sum(rows, (event) => event.reminder?.held ?? 0);
		if (held === 0) return [];
		const kept = sum(rows, (event) => event.reminder?.kept ?? 0);
		const attended = sum(rows, (event) => event.reminder?.attended ?? 0);
		return [
			{
				label,
				value: ratio(attended, kept),
				cancelled: ratio(held - kept, held),
				seats: held,
				events: rows.length,
			},
		];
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

export function outcomeOf(events: readonly InsightEvent[]) {
	const eligible = events.filter(isEligible);
	const logged = eligible.filter(hasUnregistrationLog);
	const registered = sum(eligible, (event) => event.registered);
	const showedUp = sum(eligible, (event) => event.showedUp);
	const late = sum(eligible, (event) => event.late);
	const noShows = sum(eligible, (event) => event.noShows);
	const lateUnregistered = sum(logged, (event) => event.lateUnregistrations);
	return {
		seats: registered + lateUnregistered,
		registered,
		onTime: showedUp - late,
		late,
		noShows,
		lateUnregistered,
		unregistrationsKnown: logged.length > 0,
		rate: ratio(showedUp, registered),
		eligible: eligible.length,
		held: events.length,
	};
}

export function medianOf(values: readonly number[]) {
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

export function fillTimeOf(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const hours = measured.flatMap((event) => {
		const value = hoursToFull(event);
		return value === null ? [] : [value];
	});
	return {
		median: medianOf(hours),
		filled: hours.length,
		events: measured.length,
		share: ratio(hours.length, measured.length),
	};
}

export function fillTimeBars(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketOf: (event: InsightEvent) => number | null,
): BarRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter(
			(event) => hasFillLog(event) && bucketOf(event) === index && hoursToFull(event) !== null,
		);
		const median = medianOf(group.flatMap((event) => hoursToFull(event) ?? []));
		if (median === null) return [];
		return [
			{ label, value: median, seats: sum(group, (event) => event.limit), events: group.length },
		];
	});
}

export function offersOf(events: readonly InsightEvent[]) {
	const measured = events.filter(hasFillLog);
	const at = (index: number) => sum(measured, (event) => event.offers[index] ?? 0);
	return { accepted: at(0), expired: at(1), declined: at(2), events: measured.length };
}

export function comebackOf(
	events: readonly InsightEvent[],
	semester: InsightSemester,
	open: InsightSemester,
) {
	const following = nextSemester(semester);
	if (semesterOrder(following) >= semesterOrder(open)) return null;
	const companiesIn = (target: InsightSemester) =>
		new Set(events.filter((event) => inSemester(event, target)).map((event) => event.companyId));
	const own = companiesIn(semester);
	if (own.size === 0) return null;
	const next = companiesIn(following);
	const afterNext = nextSemester(following);
	const yearLater = semesterOrder(afterNext) >= semesterOrder(open) ? null : companiesIn(afterNext);
	return {
		companies: own.size,
		returned: [...own].filter((companyId) => next.has(companyId)).length,
		returnedWithinYear: yearLater
			? [...own].filter((companyId) => next.has(companyId) || yearLater.has(companyId)).length
			: null,
	};
}
