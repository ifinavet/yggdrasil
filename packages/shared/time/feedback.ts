import { TZDate } from "@date-fns/tz";
import { addMonths } from "date-fns";
import { DAY_MS } from "./constants";
import { formatOsloDate } from "./formatting";
import { osloDateTimeToEpoch, osloToday } from "./semester";

function calendarDayAfter(timestamp: number, days: number) {
	return new Date(Date.parse(osloToday(timestamp)) + days * DAY_MS).toISOString().slice(0, 10);
}

export const REMINDER_DAYS = [3, 7, 11] as const;

export function feedbackOpensAt(eventStart: number): number {
	return osloDateTimeToEpoch(calendarDayAfter(eventStart, 1), "08:00");
}

export function feedbackRetentionAt(closedAt: number): number {
	return addMonths(new TZDate(closedAt, "UTC"), 18).getTime();
}

export function feedbackRoundAt(opensAt: number, days: number): number {
	return (
		osloDateTimeToEpoch(calendarDayAfter(opensAt, days), formatOsloDate(opensAt, "HH:mm")) +
		(opensAt % 60_000)
	);
}

export function remindersAfterLateInvitation(opensAt: number, now: number) {
	const roundsAhead = [0, ...REMINDER_DAYS].filter(
		(round) => feedbackRoundAt(opensAt, round) > now,
	).length;
	const roundsReplacedByInvitation = 1;
	return REMINDER_DAYS.slice(
		REMINDER_DAYS.length - Math.max(roundsAhead - roundsReplacedByInvitation, 0),
	);
}
