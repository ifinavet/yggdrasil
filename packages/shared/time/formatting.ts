import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { nb } from "date-fns/locale";
import { DATE_PATTERNS, OSLO_TIME_ZONE } from "./constants";

const OSLO_WALL_CLOCK = new Intl.DateTimeFormat("en-US", {
	timeZone: OSLO_TIME_ZONE,
	hourCycle: "h23",
	year: "numeric",
	month: "numeric",
	day: "numeric",
	hour: "numeric",
	minute: "numeric",
	second: "numeric",
});

function buildWallClockDate(timestamp: number, timeZone: string) {
	const parts = new Map(
		(timeZone === OSLO_TIME_ZONE
			? OSLO_WALL_CLOCK
			: new Intl.DateTimeFormat("en-US", {
					timeZone,
					hourCycle: "h23",
					year: "numeric",
					month: "numeric",
					day: "numeric",
					hour: "numeric",
					minute: "numeric",
					second: "numeric",
				})
		)
			.formatToParts(timestamp)
			.map(({ type, value }) => [type, Number(value)]),
	);
	const getDatePart = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) as number;
	return new TZDate(
		getDatePart("year"),
		getDatePart("month") - 1,
		getDatePart("day"),
		getDatePart("hour"),
		getDatePart("minute"),
		getDatePart("second"),
		new Date(timestamp).getUTCMilliseconds(),
		"UTC",
	);
}

export function formatLocalDate(timestamp: number, timeZone: string, pattern: string): string {
	return format(buildWallClockDate(timestamp, timeZone), pattern, { locale: nb });
}

export function formatOsloDate(timestamp: number, pattern: string): string {
	return formatLocalDate(timestamp, OSLO_TIME_ZONE, pattern);
}

export function formatOsloToday(): string {
	return formatOsloDate(Date.now(), DATE_PATTERNS.numericDate);
}

export function formatClockTime(minutes: number) {
	return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
