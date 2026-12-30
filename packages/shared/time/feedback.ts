import { TZDate } from "@date-fns/tz";
import { addMonths } from "date-fns";
import { DATE_PATTERNS } from "./constants";
import { formatOsloDate } from "./formatting";
import { addOsloDays, convertOsloDateTime } from "./semester";

export const REMINDER_DAYS = [3, 7, 11] as const;

export function getFeedbackOpening(eventStart: number): number {
	return convertOsloDateTime(addOsloDays(eventStart, 1), "08:00");
}

export function calculateFeedbackRetention(closedAt: number): number {
	return addMonths(new TZDate(closedAt, "UTC"), 18).getTime();
}

export function getFeedbackRoundTime(opensAt: number, days: number): number {
	return (
		convertOsloDateTime(addOsloDays(opensAt, days), formatOsloDate(opensAt, DATE_PATTERNS.time)) +
		(opensAt % 60_000)
	);
}

export function listLateInvitationReminders(opensAt: number, now: number) {
	const remainingRoundCount = [0, ...REMINDER_DAYS].filter(
		(round) => getFeedbackRoundTime(opensAt, round) > now,
	).length;
	const replacedRoundCount = 1;
	return REMINDER_DAYS.slice(
		REMINDER_DAYS.length - Math.max(remainingRoundCount - replacedRoundCount, 0),
	);
}
