import { formatDay, formatOsloDate } from "@workspace/shared/time";
import { capitalize, formatOrList } from "@workspace/shared/utils";

const MOMENT_STYLES = {
	day: "d. MMM",
	dayTime: "d. MMM, HH:mm",
	longDay: "d. MMMM",
	time: "HH:mm",
} as const;

export function formatMoment(epoch: number, style: keyof typeof MOMENT_STYLES): string {
	return formatOsloDate(epoch, MOMENT_STYLES[style]).replace(/\.(?=,|$)/, "");
}

export function formatShortDay(date: string): string {
	return formatDay(date, "short").replace(/\.$/, "");
}

export function formatShortDayTitle(date: string): string {
	return capitalize(formatShortDay(date));
}

export function formatDayList(dates: readonly string[]): string {
	return formatOrList(dates.map(formatShortDay));
}

export function getDayOfMonth(date: string): number {
	return Number(date.slice(8, 10));
}

export function formatMonthLabel(date: string): string {
	return capitalize(formatDay(date, "month"));
}
