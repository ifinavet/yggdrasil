import { z } from "zod";
import {
	AUTUMN_FIRST_MONTH,
	AUTUMN_SEMESTER_LAST_DAY,
	getOsloDay,
	isIsoDate,
	SPRING_SEMESTER_FIRST_DAY,
} from "../time";

const MID_YEAR_TERM_END = "06-15";

export function getBoardTermEnd(now: number) {
	const today = getOsloDay(now);
	const year = Number(today.slice(0, 4));
	const isAutumnStart =
		Number(today.slice(5, 7)) > AUTUMN_FIRST_MONTH && today.slice(5) < AUTUMN_SEMESTER_LAST_DAY;
	if (isAutumnStart) return `${year + 1}-${MID_YEAR_TERM_END}`;
	const boardYear = today.slice(5) < AUTUMN_SEMESTER_LAST_DAY ? year : year + 1;
	return `${boardYear + 1}-${SPRING_SEMESTER_FIRST_DAY}`;
}

export const termEndSchema = z
	.string()
	.refine(
		(date) => !date || (isIsoDate(date) && date > getOsloDay(Date.now())),
		"Velg en dato frem i tid.",
	);
