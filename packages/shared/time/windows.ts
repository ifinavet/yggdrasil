import { TZDate } from "@date-fns/tz";
import { eachDayOfInterval } from "date-fns";
import { HOUR_MS, MINUTES_PER_DAY, WORKDAYS } from "./constants";
import { formatLocalDate } from "./formatting";
import { isIsoDate, toIsoDay } from "./semester";

export type TimeInterval = Readonly<{ start: number; end: number }>;
export type LocalMinuteWindow = TimeInterval & Readonly<{ day: string }>;

export function getHourStart(timestamp: number) {
	return Math.floor(timestamp / HOUR_MS) * HOUR_MS;
}

export function calculateHourSpan(from: number, to: number) {
	return (to - from) / HOUR_MS;
}

export function isValidTimeWindows(windows: readonly LocalMinuteWindow[], maxWindows = Infinity) {
	if (windows.length > maxWindows) return false;
	const sorted = [...windows].sort((a, b) => a.day.localeCompare(b.day) || a.start - b.start);
	return sorted.every(
		(window, index) =>
			isIsoDate(window.day) &&
			Number.isInteger(window.start) &&
			Number.isInteger(window.end) &&
			window.start >= 0 &&
			window.start < window.end &&
			window.end <= MINUTES_PER_DAY &&
			(index === 0 ||
				sorted[index - 1]?.day !== window.day ||
				(sorted[index - 1]?.end ?? 0) <= window.start),
	);
}

export function getLocalDateMinute(
	timestamp: number,
	timeZone: string,
): Readonly<{ day: string; minute: number }> {
	const [day, clock] = formatLocalDate(timestamp, timeZone, "yyyy-MM-dd HH:mm").split(" ");
	const [hour, minute] = (clock ?? "").split(":").map(Number);
	return { day: day ?? "", minute: (hour ?? 0) * 60 + (minute ?? 0) };
}

export function buildLocalWindow(
	timestamp: number,
	durationMinutes: number,
	timeZone: string,
): LocalMinuteWindow {
	const { day, minute } = getLocalDateMinute(timestamp, timeZone);
	return { day, start: minute, end: minute + durationMinutes };
}

export function listCalendarDays(firstDay: string, lastDay: string, timeZone: string): string[] {
	const [firstYear = 0, firstMonth = 1, firstDate = 1] = firstDay.split("-").map(Number);
	const [lastYear = 0, lastMonth = 1, lastDate = 1] = lastDay.split("-").map(Number);
	const first = new TZDate(firstYear, firstMonth - 1, firstDate, timeZone);
	const last = new TZDate(lastYear, lastMonth - 1, lastDate, timeZone);
	return eachDayOfInterval({ start: first, end: last }).map(toIsoDay);
}

export function listWeekdays(firstDay: string, lastDay: string, timeZone: string): string[] {
	return listCalendarDays(firstDay, lastDay, timeZone).filter((day) =>
		WORKDAYS.includes(new Date(`${day}T12:00:00Z`).getUTCDay()),
	);
}

export function isOverlapping(a: LocalMinuteWindow, b: LocalMinuteWindow): boolean {
	return a.day === b.day && a.start < b.end && b.start < a.end;
}

export function isWindowCovered(
	windows: readonly LocalMinuteWindow[],
	target: LocalMinuteWindow,
): boolean {
	return isIntervalCovered(
		windows.filter((window) => window.day === target.day),
		target,
	);
}

export function isIntervalCovered(windows: readonly TimeInterval[], target: TimeInterval): boolean {
	let coverageEnd = target.start;
	const ordered = [...windows].sort((a, b) => a.start - b.start);
	for (const window of ordered) {
		if (window.start > coverageEnd) return false;
		coverageEnd = Math.max(coverageEnd, window.end);
		if (coverageEnd >= target.end) return true;
	}
	return false;
}
