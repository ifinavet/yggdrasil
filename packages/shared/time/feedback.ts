import { TZDate } from "@date-fns/tz";
import { addMonths } from "date-fns";
import { formatOsloDate } from "./formatting";
import { osloDateTimeToEpoch, osloDayAfter } from "./semester";

export const REMINDER_DAYS = [3, 7, 11] as const;

/** Next calendar day at 08:00 in Oslo, including daylight-saving transitions. */
export function feedbackOpensAt(eventStart: number): number {
	return osloDateTimeToEpoch(osloDayAfter(eventStart, 1), "08:00");
}

/** Eighteen UTC calendar months, clamped to the last day of the target month. */
export function feedbackRetentionAt(closedAt: number): number {
	return addMonths(new TZDate(closedAt, "UTC"), 18).getTime();
}

/** Keeps reminders and closure at the same Oslo time when daylight saving changes. */
export function feedbackRoundAt(opensAt: number, days: number): number {
	return (
		osloDateTimeToEpoch(osloDayAfter(opensAt, days), formatOsloDate(opensAt, "HH:mm")) +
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
