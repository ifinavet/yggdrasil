import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import {
	AUTUMN_FIRST_MONTH,
	AUTUMN_SEMESTER_LAST_DAY,
	DATE_PATTERNS,
	OSLO_TIME_ZONE,
	SPRING_SEMESTER_FIRST_DAY,
} from "./constants";
import { getOsloDay, getSemesterPeriod, type SemesterRef, type SemesterTerm } from "./semester";

export const EVENT_SEMESTERS = ["vår", "høst"] as const;
export type EventSemester = (typeof EVENT_SEMESTERS)[number];
export type CalendarSemester = { semester: EventSemester; year: number };

export const TERM_BY_SEMESTER: Record<EventSemester, SemesterTerm> = {
	vår: "spring",
	høst: "autumn",
};

export const SEMESTER_BY_TERM: Record<SemesterTerm, EventSemester> = {
	spring: "vår",
	autumn: "høst",
};

export const EVENT_SEMESTER_LABELS: Record<EventSemester, string> = {
	vår: "Vår",
	høst: "Høst",
};

export function formatSemesterLabel({ semester, year }: CalendarSemester): string {
	return `${EVENT_SEMESTER_LABELS[semester]} ${year}`;
}

export function formatSemesterCode({ semester, year }: CalendarSemester): string {
	return `${EVENT_SEMESTER_LABELS[semester].charAt(0)}${String(year).slice(-2)}`;
}

export const MONTH_NAMES = Array.from({ length: 12 }, (_, month) =>
	format(new Date(2000, month, 1), DATE_PATTERNS.month, { locale: nb }),
);

export function isEventSemester(value: string | null | undefined): value is EventSemester {
	return EVENT_SEMESTERS.includes(value as EventSemester);
}

function getOsloYearMonth(timestamp: number) {
	const [year, month] = getOsloDay(timestamp).split("-").map(Number) as [number, number];
	return { year, monthIndex: month - 1 };
}

export function formatOsloMonthName(timestamp: number): string {
	return MONTH_NAMES[getOsloYearMonth(timestamp).monthIndex] as string;
}

export function getEventSemester(timestamp: number): CalendarSemester {
	const { year, monthIndex } = getOsloYearMonth(timestamp);
	return { semester: monthIndex < AUTUMN_FIRST_MONTH ? "vår" : "høst", year };
}

export function isSemesterRunning(now: number) {
	const day = getOsloDay(now).slice(5);
	return day >= SPRING_SEMESTER_FIRST_DAY && day <= AUTUMN_SEMESTER_LAST_DAY;
}

export function getLatestSemester(now: number): CalendarSemester {
	const { semester, year } = getEventSemester(now);
	return semester === "vår" && !isSemesterRunning(now)
		? { semester: "høst", year: year - 1 }
		: { semester, year };
}

export function hasSemesterEnded(semester: SemesterRef, now: number): boolean {
	return getSemesterPeriod(semester).lastDate < getOsloDay(now);
}

export function getEventSemesterRange(
	semester: EventSemester,
	year: number,
): { start: number; end: number } {
	const [startMonth, endYear, endMonth] =
		semester === "vår" ? [0, year, AUTUMN_FIRST_MONTH] : [AUTUMN_FIRST_MONTH, year + 1, 0];
	return {
		start: new TZDate(year, startMonth, 1, OSLO_TIME_ZONE).getTime(),
		end: new TZDate(endYear, endMonth, 1, OSLO_TIME_ZONE).getTime(),
	};
}
