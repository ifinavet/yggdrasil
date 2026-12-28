import { getISODay, parseISO } from "date-fns";
import { formatSemesterDay, type SemesterRef } from "../time";
import { addIsoDays } from "./holidays";

const AUTUMN_START = "07-01";
const DAYS_PER_WEEK = 7;
const FRIDAY = 5;
const MIN_DAYS_BETWEEN = 3;
const SUGGESTED_OFFSETS = [-7, 7, 1, 2, -1, 8, -6, 14];
const MAX_SUGGESTIONS = 3;

export function meetingSemester(date: string): SemesterRef {
	return {
		year: Number(date.slice(0, 4)),
		term: date.slice(5) < AUTUMN_START ? "spring" : "autumn",
	};
}

export function meetingDates({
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
		taken,
		collision,
	}: Readonly<{
		today: string;
		taken: readonly string[];
		collision: (date: string) => string | undefined;
	}>,
): string[] {
	const crowded = new Set(
		taken.flatMap((other) =>
			Array.from({ length: 2 * MIN_DAYS_BETWEEN - 1 }, (_, index) =>
				addIsoDays(other, index - MIN_DAYS_BETWEEN + 1),
			),
		),
	);
	return SUGGESTED_OFFSETS.map((offset) => addIsoDays(date, offset))
		.filter(
			(option) =>
				option > today &&
				getISODay(parseISO(option)) <= FRIDAY &&
				!crowded.has(option) &&
				!collision(option),
		)
		.slice(0, MAX_SUGGESTIONS)
		.sort((a, b) => a.localeCompare(b));
}

export function meetingLines({
	date,
	time,
	room,
	secretary,
}: Readonly<{ date: string; time: string; room: string; secretary?: string }>): string[] {
	return [
		`📍 ${room}`,
		`🕢 Kl. ${time}, ${formatSemesterDay(date, "longNoYear")}`,
		...(secretary ? [`Referent: ${secretary}`] : []),
	];
}
