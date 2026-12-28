import { TZDate } from "@date-fns/tz";
import { semesterName as termName } from "../semester/labels";
import {
	DAY_MS,
	type EventSemester,
	eventSemesterRange,
	getEventSemester,
	latestSemester,
	OSLO_TIME_ZONE,
	osloDateTimeToEpoch,
} from "../time";
import { TERM_BY_SEMESTER } from "../time/event-semester";

export type InsightSemester = { semester: EventSemester; year: number };
export type SemesterScope = InsightSemester | "all";
export type SeasonFilter = "all" | EventSemester;

export const FIRST_INSIGHT_SEMESTER: InsightSemester = { semester: "vår", year: 2024 };
export const FIRST_INSIGHT_START = eventSemesterRange("vår", 2024).start;
export const FIRST_CLASSIFIED_START = eventSemesterRange("høst", 2024).start;

export const REGISTRATION_LOG_FROM = osloDateTimeToEpoch("2026-09-26", "00:00");
export const REMINDER_LOG_FROM = osloDateTimeToEpoch("2026-10-01", "00:00");
export const INVOICES_FROM = osloDateTimeToEpoch("2026-09-27", "00:00");
export const DECLINE_REASONS_FROM = osloDateTimeToEpoch("2026-12-19", "00:00");

const SEASON_LETTERS: Record<EventSemester, string> = { vår: "V", høst: "H" };

export function semesterCode({ semester, year }: InsightSemester) {
	return `${SEASON_LETTERS[semester]}${String(year).slice(-2)}`;
}

export function semesterName({ semester, year }: InsightSemester) {
	return termName(TERM_BY_SEMESTER[semester], year);
}

export function parseSemesterCode(code: string | null | undefined): InsightSemester | null {
	const match = /^([VH])(\d{2})$/.exec(code ?? "");
	if (!match) return null;
	const found: InsightSemester = {
		semester: match[1] === "V" ? "vår" : "høst",
		year: 2000 + Number(match[2]),
	};
	return found.year >= FIRST_INSIGHT_SEMESTER.year ? found : null;
}

export function sameSemester(a: InsightSemester, b: InsightSemester) {
	return a.semester === b.semester && a.year === b.year;
}

export function semesterOrder({ semester, year }: InsightSemester) {
	return year * 2 + (semester === "høst" ? 1 : 0);
}

export function nextSemester({ semester, year }: InsightSemester): InsightSemester {
	return semester === "vår" ? { semester: "høst", year } : { semester: "vår", year: year + 1 };
}

export function insightSemesters(now: number): InsightSemester[] {
	const open = latestSemester(now);
	const semesters: InsightSemester[] = [];
	let current = FIRST_INSIGHT_SEMESTER;
	while (semesterOrder(current) <= semesterOrder(open)) {
		semesters.push(current);
		current = nextSemester(current);
	}
	return semesters;
}

export function insightSemester(timestamp: number): InsightSemester | null {
	const found = getEventSemester(timestamp);
	return found.year < FIRST_INSIGHT_SEMESTER.year ? null : found;
}

export function sameDateLastYear(now: number) {
	const date = new TZDate(now, OSLO_TIME_ZONE);
	date.setFullYear(date.getFullYear() - 1);
	return date.getTime();
}

export function parseSeason(value: string | null | undefined): SeasonFilter {
	if (value === "høst" || value === "vår") return value;
	return "all";
}

export function weekInSemester(start: number, semesterStart: number) {
	return Math.floor((start - semesterStart) / (7 * DAY_MS)) + 1;
}
