import { TZDate } from "@date-fns/tz";
import { addMonths } from "date-fns";
import { DATE_PATTERNS } from "./constants";
import { formatOsloDate } from "./formatting";
import { osloDateTimeToEpoch, osloDayAfter } from "./semester";

export const REMINDER_DAYS = [3, 7, 11] as const;

export function feedbackOpensAt(eventStart: number): number {
	return osloDateTimeToEpoch(osloDayAfter(eventStart, 1), "08:00");
}

export function feedbackRetentionAt(closedAt: number): number {
	return addMonths(new TZDate(closedAt, "UTC"), 18).getTime();
}

export function feedbackRoundAt(opensAt: number, days: number): number {
	return (
		osloDateTimeToEpoch(osloDayAfter(opensAt, days), formatOsloDate(opensAt, DATE_PATTERNS.time)) +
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
