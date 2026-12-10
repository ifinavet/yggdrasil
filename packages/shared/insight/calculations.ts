import { eventSemesterRange } from "../time";
import { GOT_SEAT_LABELS, LEAD_LABELS, REMINDER_LABELS, type ReminderFacts } from "./seats";
import {
	type InsightSemester,
	insightSemesterOf,
	sameDateLastYear,
	sameSemester,
	semesterCode,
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
};

export type BarRow = {
	label: string;
	value: number | null;
	seats: number | null;
	events: number;
	cancelled?: number | null;
};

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
				cancelled: group === 2 ? null : ratio(held - kept, held),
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
