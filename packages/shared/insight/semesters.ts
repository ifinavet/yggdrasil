import { TZDate } from "@date-fns/tz";
import { formatSemesterName as termName } from "../semester/labels";
import {
	type CalendarSemester,
	convertOsloDateTime,
	DAY_MS,
	type EventSemester,
	getEventSemester,
	getEventSemesterRange,
	getLatestSemester,
	OSLO_TIME_ZONE,
} from "../time";
import { TERM_BY_SEMESTER } from "../time/event-semester";

export type SemesterScope = CalendarSemester | "all";
export type SeasonFilter = "all" | EventSemester;

export const FIRST_INSIGHT_SEMESTER: CalendarSemester = { semester: "vår", year: 2013 };
export const FIRST_INSIGHT_START = getEventSemesterRange("vår", 2013).start;
export const FIRST_TRACKED_SEMESTER: CalendarSemester = { semester: "vår", year: 2024 };
export const FIRST_CLASSIFIED_START = getEventSemesterRange("høst", 2024).start;

export const REGISTRATION_LOG_START = convertOsloDateTime("2026-09-26", "00:00");
export const REMINDER_LOG_START = convertOsloDateTime("2026-10-01", "00:00");
export const INVOICE_START = convertOsloDateTime("2026-09-27", "00:00");
export const DECLINE_REASON_START = convertOsloDateTime("2026-12-19", "00:00");

export function formatInsightSemester({ semester, year }: CalendarSemester) {
	return termName(TERM_BY_SEMESTER[semester], year);
}

export function parseSemesterCode(code: string | null | undefined): CalendarSemester | null {
	const match = /^([VH])(\d{2})$/.exec(code ?? "");
	if (!match) return null;
	const parsedSemester: CalendarSemester = {
		semester: match[1] === "V" ? "vår" : "høst",
		year: 2000 + Number(match[2]),
	};
	return parsedSemester.year >= FIRST_INSIGHT_SEMESTER.year ? parsedSemester : null;
}

export function isSameSemester(a: CalendarSemester, b: CalendarSemester) {
	return a.semester === b.semester && a.year === b.year;
}

export function getSemesterOrder({ semester, year }: CalendarSemester) {
	return year * 2 + (semester === "høst" ? 1 : 0);
}

export function getNextSemester({ semester, year }: CalendarSemester): CalendarSemester {
	return semester === "vår" ? { semester: "høst", year } : { semester: "vår", year: year + 1 };
}

export function listInsightSemesters(now: number): CalendarSemester[] {
	const open = getLatestSemester(now);
	const semesters: CalendarSemester[] = [];
	let current = FIRST_INSIGHT_SEMESTER;
	while (getSemesterOrder(current) <= getSemesterOrder(open)) {
		semesters.push(current);
		current = getNextSemester(current);
	}
	return semesters;
}

export function getInsightSemester(timestamp: number): CalendarSemester | null {
	const timestampSemester = getEventSemester(timestamp);
	return timestampSemester.year < FIRST_INSIGHT_SEMESTER.year ? null : timestampSemester;
}

export function getSameDateLastYear(now: number) {
	const date = new TZDate(now, OSLO_TIME_ZONE);
	date.setFullYear(date.getFullYear() - 1);
	return date.getTime();
}

export function parseSeason(value: string | null | undefined): SeasonFilter {
	if (value === "høst" || value === "vår") return value;
	return "all";
}

export function calculateSemesterWeek(start: number, semesterStart: number) {
	return Math.floor((start - semesterStart) / (7 * DAY_MS)) + 1;
}
