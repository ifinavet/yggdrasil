import { isWeekend, parseISO } from "date-fns";
import { formatDay, getDayTerm, type SemesterRef } from "../time";
import { addIsoDays } from "./holidays";

const JULY = 6;
const DAYS_PER_WEEK = 7;
const MIN_MEETING_GAP_DAYS = 3;
const SUGGESTED_OFFSETS = [-7, 7, 1, 2, -1, 8, -6, 14];
const MAX_SUGGESTIONS = 3;

export function getMeetingSemester(date: string): SemesterRef {
	return getDayTerm(date, JULY);
}

export function buildMeetingDates({
	firstDate,
	lastDate,
	intervalWeeks,
}: Readonly<{ firstDate: string; lastDate: string; intervalWeeks: number }>): string[] {
	const dates: string[] = [];
	for (
		let date = firstDate;
		date <= lastDate;
		date = addIsoDays(date, intervalWeeks * DAYS_PER_WEEK)
	) {
		dates.push(date);
	}
	return dates;
}

export function suggestDates(
	date: string,
	{
		today,
		meetingDates,
		findCollision,
	}: Readonly<{
		today: string;
		meetingDates: readonly string[];
		findCollision: (date: string) => string | undefined;
	}>,
): string[] {
	const blockedDates = new Set(
		meetingDates.flatMap((meetingDate) =>
			Array.from({ length: 2 * MIN_MEETING_GAP_DAYS - 1 }, (_, index) =>
				addIsoDays(meetingDate, index - MIN_MEETING_GAP_DAYS + 1),
			),
		),
	);
	return SUGGESTED_OFFSETS.map((offset) => addIsoDays(date, offset))
		.filter(
			(option) =>
				option > today &&
				!isWeekend(parseISO(option)) &&
				!blockedDates.has(option) &&
				!findCollision(option),
		)
		.slice(0, MAX_SUGGESTIONS)
		.sort((a, b) => a.localeCompare(b));
}

export function formatMeetingLines({
	date,
	time,
	room,
	secretary,
}: Readonly<{ date: string; time: string; room: string; secretary?: string }>): string[] {
	return [
		`📍 ${room}`,
		`🕢 Kl. ${time}, ${formatDay(date, "longNoYear")}`,
		...(secretary ? [`Referent: ${secretary}`] : []),
	];
}
