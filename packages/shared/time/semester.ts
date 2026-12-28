import { TZDate, tz } from "@date-fns/tz";
import { eachDayOfInterval, format, isThursday, isTuesday, isValid, parse } from "date-fns";
import { nb } from "date-fns/locale";
import {
	AUTUMN_FIRST_MONTH,
	AUTUMN_SEMESTER_FIRST_DAY,
	AUTUMN_SEMESTER_LAST_DAY,
	DATE_PATTERNS,
	DAY_MS,
	OSLO_TIME_ZONE,
	SPRING_SEMESTER_FIRST_DAY,
	SPRING_SEMESTER_LAST_DAY,
} from "./constants";
import { formatLocalDate } from "./formatting";

const IN_OSLO = { in: tz(OSLO_TIME_ZONE) };
const DAY_FORMAT = "yyyy-MM-dd";
const TIME_FORMAT = "HH:mm";

export const SEMESTER_TERMS = ["spring", "autumn"] as const;
export type SemesterTerm = (typeof SEMESTER_TERMS)[number];

export type SemesterRef = { year: number; term: SemesterTerm };

export function isIsoDate(value: string): boolean {
	return parseStrict(value, DAY_FORMAT) !== null;
}

export function isClockTime(value: string): boolean {
	return parseStrict(value, TIME_FORMAT) !== null;
}

export function toIsoDay(day: Date): string {
	return format(day, DAY_FORMAT);
}

export function osloToday(now: number): string {
	return osloClock(now).slice(0, DAY_FORMAT.length);
}

export function osloDayAfter(timestamp: number, days: number): string {
	return new Date(Date.parse(osloToday(timestamp)) + days * DAY_MS)
		.toISOString()
		.slice(0, DAY_FORMAT.length);
}

const OSLO_CLOCK = new Intl.DateTimeFormat("sv-SE", {
	timeZone: OSLO_TIME_ZONE,
	dateStyle: "short",
	timeStyle: "short",
});

function osloClock(epoch: number): string {
	return OSLO_CLOCK.format(epoch);
}

type Clock = [year: number, month: number, day: number, hours: number, minutes: number];

function fromLocalClock(value: string, timeZone: string): number {
	const [year, month, day, hours, minutes] = value.split(/[- :]/).map(Number) as Clock;
	return new TZDate(year, month - 1, day, hours, minutes, timeZone).getTime();
}

export function localDateTimeToEpoch(date: string, time: string, timeZone: string): number {
	const value = `${date} ${time}`;
	const epoch = fromLocalClock(value, timeZone);
	if (Number.isNaN(epoch) || formatLocalDate(epoch, timeZone, "yyyy-MM-dd HH:mm") !== value) {
		throw new Error(`Invalid local date or time (${timeZone}): ${value}`);
	}
	return epoch;
}

export function osloDateTimeToEpoch(date: string, time: string): number {
	return localDateTimeToEpoch(date, time, OSLO_TIME_ZONE);
}

export function presentationDaysBetween(firstDate: string, lastDate: string): string[] {
	return eachDayOfInterval(
		{
			start: parseStrictOrThrow(firstDate, DAY_FORMAT),
			end: parseStrictOrThrow(lastDate, DAY_FORMAT),
		},
		IN_OSLO,
	)
		.filter(isPresentationWeekday)
		.map((day) => format(day, DAY_FORMAT));
}

const DAY_STYLES = {
	short: "EEE d. MMM",
	long: "PPPP",
	longNoYear: "EEEE d. MMMM",
	weekdayDay: "EEE d.",
	weekdayMin: "EEEEEE",
	month: "LLLL",
	monthShort: "LLL",
	dayMonth: DATE_PATTERNS.dayMonth,
	dayMonthYear: DATE_PATTERNS.dayMonthYear,
	dayMonthShort: DATE_PATTERNS.shortDate,
	numeric: DATE_PATTERNS.numericDate,
	numericNoYear: "dd.MM",
} as const;

export function formatDay(date: string, style: keyof typeof DAY_STYLES = "short"): string {
	return format(parseStrictOrThrow(date, DAY_FORMAT), DAY_STYLES[style], {
		...IN_OSLO,
		locale: nb,
	});
}

export function termOfDay(date: string, autumnFirstMonth = AUTUMN_FIRST_MONTH): SemesterRef {
	const day = parseStrictOrThrow(date, DAY_FORMAT);
	return {
		year: day.getFullYear(),
		term: day.getMonth() < autumnFirstMonth ? "spring" : "autumn",
	};
}

export function semesterPeriod({ year, term }: SemesterRef) {
	const [first, last] =
		term === "spring"
			? [SPRING_SEMESTER_FIRST_DAY, SPRING_SEMESTER_LAST_DAY]
			: [AUTUMN_SEMESTER_FIRST_DAY, AUTUMN_SEMESTER_LAST_DAY];
	return { firstDate: `${year}-${first}`, lastDate: `${year}-${last}` };
}

export function termAfter({ year, term }: SemesterRef): SemesterRef {
	return term === "spring" ? { year, term: "autumn" } : { year: year + 1, term: "spring" };
}

export function nextTermAfter(today: string): SemesterRef {
	return termAfter(termOfDay(today));
}

export function currentAndNextTerm(today: string): [SemesterRef, SemesterRef] {
	const current = termOfDay(today);
	return [current, termAfter(current)];
}

export function semesterSortKey({ year, term }: SemesterRef): number {
	return year * 2 + (term === "autumn" ? 1 : 0);
}

export function compareSemesters(a: SemesterRef, b: SemesterRef): number {
	return semesterSortKey(a) - semesterSortKey(b);
}

export function isSameSemester(a: SemesterRef, b: SemesterRef): boolean {
	return a.year === b.year && a.term === b.term;
}

export function hasDeadlinePassed(
	semester: { applicationDeadline?: string },
	today: string,
): boolean {
	return semester.applicationDeadline !== undefined && semester.applicationDeadline < today;
}

export function defaultApplicationSemester<
	T extends SemesterRef & { applicationDeadline?: string },
>(today: string, choices: readonly T[]): T | null {
	const deadlineLeft = choices.filter((choice) => !hasDeadlinePassed(choice, today));
	const sorted = [...(deadlineLeft.length > 0 ? deadlineLeft : choices)].sort(compareSemesters);
	const current = semesterSortKey(termOfDay(today));
	const next = semesterSortKey(nextTermAfter(today));
	return (
		sorted.find((choice) => semesterSortKey(choice) === next) ??
		sorted.find((choice) => semesterSortKey(choice) >= current) ??
		sorted.at(-1) ??
		null
	);
}

const MAX_TERMS_AHEAD = 20;

export function firstMissingTerm(today: string, existing: readonly SemesterRef[]): SemesterRef {
	let candidate = termOfDay(today);
	for (let step = 0; step < MAX_TERMS_AHEAD; step++) {
		if (!existing.some((semester) => isSameSemester(semester, candidate))) return candidate;
		candidate = termAfter(candidate);
	}
	return candidate;
}

function isPresentationWeekday(day: Date): boolean {
	return isTuesday(day) || isThursday(day);
}

function parseStrict(value: string, pattern: string): Date | null {
	const date = parse(value, pattern, new Date(), IN_OSLO);
	return isValid(date) && format(date, pattern) === value ? date : null;
}

function parseStrictOrThrow(value: string, pattern: string): Date {
	const date = parseStrict(value, pattern);
	if (!date) throw new Error(`Invalid Oslo date or time: ${value}`);
	return date;
}
