import { TZDate, tz } from "@date-fns/tz";
import { eachDayOfInterval, format, getISODay, isValid, parse } from "date-fns";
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

const OSLO_CONTEXT = { in: tz(OSLO_TIME_ZONE) };
const DAY_FORMAT = "yyyy-MM-dd";
const TIME_FORMAT = "HH:mm";

export const PRESENTATION_WEEKDAYS: readonly number[] = [2, 4];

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

export function getOsloDay(now: number): string {
	return formatOsloClock(now).slice(0, DAY_FORMAT.length);
}

export function addOsloDays(timestamp: number, days: number): string {
	return new Date(Date.parse(getOsloDay(timestamp)) + days * DAY_MS)
		.toISOString()
		.slice(0, DAY_FORMAT.length);
}

const OSLO_CLOCK = new Intl.DateTimeFormat("sv-SE", {
	timeZone: OSLO_TIME_ZONE,
	dateStyle: "short",
	timeStyle: "short",
});

function formatOsloClock(epoch: number): string {
	return OSLO_CLOCK.format(epoch);
}

type Clock = [year: number, month: number, day: number, hours: number, minutes: number];

function fromLocalClock(value: string, timeZone: string): number {
	const [year, month, day, hours, minutes] = value.split(/[- :]/).map(Number) as Clock;
	return new TZDate(year, month - 1, day, hours, minutes, timeZone).getTime();
}

export function convertLocalDateTime(date: string, time: string, timeZone: string): number {
	const value = `${date} ${time}`;
	const epoch = fromLocalClock(value, timeZone);
	if (Number.isNaN(epoch) || formatLocalDate(epoch, timeZone, "yyyy-MM-dd HH:mm") !== value) {
		throw new Error(`Invalid local date or time (${timeZone}): ${value}`);
	}
	return epoch;
}

export function convertOsloDateTime(date: string, time: string): number {
	return convertLocalDateTime(date, time, OSLO_TIME_ZONE);
}

export function listPresentationDays(firstDate: string, lastDate: string): string[] {
	return eachDayOfInterval(
		{
			start: parseStrictOrThrow(firstDate, DAY_FORMAT),
			end: parseStrictOrThrow(lastDate, DAY_FORMAT),
		},
		OSLO_CONTEXT,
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
		...OSLO_CONTEXT,
		locale: nb,
	});
}

export function getDayTerm(date: string, autumnFirstMonth = AUTUMN_FIRST_MONTH): SemesterRef {
	const day = parseStrictOrThrow(date, DAY_FORMAT);
	return {
		year: day.getFullYear(),
		term: day.getMonth() < autumnFirstMonth ? "spring" : "autumn",
	};
}

export function getSemesterPeriod({ year, term }: SemesterRef) {
	const [first, last] =
		term === "spring"
			? [SPRING_SEMESTER_FIRST_DAY, SPRING_SEMESTER_LAST_DAY]
			: [AUTUMN_SEMESTER_FIRST_DAY, AUTUMN_SEMESTER_LAST_DAY];
	return { firstDate: `${year}-${first}`, lastDate: `${year}-${last}` };
}

export function getNextTerm({ year, term }: SemesterRef): SemesterRef {
	return term === "spring" ? { year, term: "autumn" } : { year: year + 1, term: "spring" };
}

export function getUpcomingTerm(today: string): SemesterRef {
	return getNextTerm(getDayTerm(today));
}

export function getTermPair(today: string): [SemesterRef, SemesterRef] {
	const current = getDayTerm(today);
	return [current, getNextTerm(current)];
}

export function buildSemesterSortKey({ year, term }: SemesterRef): number {
	return year * 2 + (term === "autumn" ? 1 : 0);
}

export function compareSemesters(a: SemesterRef, b: SemesterRef): number {
	return buildSemesterSortKey(a) - buildSemesterSortKey(b);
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

export function pickDefaultSemester<T extends SemesterRef & { applicationDeadline?: string }>(
	today: string,
	semesters: readonly T[],
): T | null {
	const openSemesters = semesters.filter((choice) => !hasDeadlinePassed(choice, today));
	const sorted = [...(openSemesters.length > 0 ? openSemesters : semesters)].sort(compareSemesters);
	const currentKey = buildSemesterSortKey(getDayTerm(today));
	const nextKey = buildSemesterSortKey(getUpcomingTerm(today));
	return (
		sorted.find((choice) => buildSemesterSortKey(choice) === nextKey) ??
		sorted.find((choice) => buildSemesterSortKey(choice) >= currentKey) ??
		sorted.at(-1) ??
		null
	);
}

const MAX_TERM_LOOKAHEAD = 20;

export function findFirstMissingTerm(
	today: string,
	semesters: readonly SemesterRef[],
): SemesterRef {
	let candidate = getDayTerm(today);
	for (let step = 0; step < MAX_TERM_LOOKAHEAD; step++) {
		if (!semesters.some((semester) => isSameSemester(semester, candidate))) return candidate;
		candidate = getNextTerm(candidate);
	}
	return candidate;
}

function isPresentationWeekday(day: Date): boolean {
	return PRESENTATION_WEEKDAYS.includes(getISODay(day));
}

function parseStrict(value: string, pattern: string): Date | null {
	const date = parse(value, pattern, new Date(), OSLO_CONTEXT);
	return isValid(date) && format(date, pattern) === value ? date : null;
}

function parseStrictOrThrow(value: string, pattern: string): Date {
	const date = parseStrict(value, pattern);
	if (!date) throw new Error(`Invalid Oslo date or time: ${value}`);
	return date;
}
