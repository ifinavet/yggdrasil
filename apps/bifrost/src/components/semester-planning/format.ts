import { formatOsloDate, formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";

const MOMENT_STYLES = {
	day: "d. MMM",
	dayTime: "d. MMM, HH:mm",
	longDay: "d. MMMM",
	time: "HH:mm",
} as const;

export function formatMoment(epoch: number, style: keyof typeof MOMENT_STYLES): string {
	return formatOsloDate(epoch, MOMENT_STYLES[style]).replace(/\.(?=,|$)/, "");
}

export function shortDay(date: string): string {
	return formatSemesterDay(date, "short").replace(/\.$/, "");
}

export function shortDayTitle(date: string): string {
	return capitalize(shortDay(date));
}

export function longDay(date: string): string {
	return formatSemesterDay(date, "longNoYear");
}

export function studentRange(min: number, max: number): string {
	return min === max ? String(max) : `${min}–${max}`;
}

const OR_LIST = new Intl.ListFormat("nb-NO", { type: "disjunction" });

export function daysList(dates: readonly string[]): string {
	return OR_LIST.format(dates.map(shortDay));
}

export function dayOfMonth(date: string): number {
	return Number(date.slice(8, 10));
}

export function monthLabel(date: string): string {
	return capitalize(formatSemesterDay(date, "month"));
}

export function initials(name: string): string {
	return name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part.charAt(0).toUpperCase())
		.join("");
}
