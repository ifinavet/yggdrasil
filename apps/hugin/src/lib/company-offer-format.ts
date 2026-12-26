import { semesterName } from "@workspace/shared/semester/labels";
import {
	DATE_PATTERNS,
	formatOsloDate,
	formatSemesterDay,
	osloToday,
	type SemesterRef,
	termOfDay,
} from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { dateCellParts, dayAndMonth } from "./company-application-format";

export function offerDayHeading(date: string): string {
	return capitalize(formatSemesterDay(date, "long"));
}

export function pickableDayLabel(date: string): string {
	return `${dateCellParts(date).weekday} ${dayAndMonth(date)}`;
}

export function dayInSentence(date: string): string {
	return pickableDayLabel(date).toLowerCase();
}

export function osloDayMonth(epoch: number): string {
	return dayAndMonth(osloToday(epoch));
}

export function osloDayAndTime(epoch: number): string {
	return `${osloDayMonth(epoch)} kl. ${formatOsloDate(epoch, DATE_PATTERNS.time)}`;
}

export function offerSemesterName(
	{ semester, date }: { semester?: SemesterRef; date: string },
	{ inSentence = false } = {},
): string {
	const { term, year } = semester ?? termOfDay(date);
	return semesterName(term, year, { inSentence });
}
