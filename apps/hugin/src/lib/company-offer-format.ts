import { formatSemesterName } from "@workspace/shared/semester/labels";
import {
	DATE_PATTERNS,
	formatDay,
	formatOsloDate,
	getDayTerm,
	type SemesterRef,
} from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { formatDateCell } from "./company-application-format";

export function formatOfferDayHeading(date: string): string {
	return capitalize(formatDay(date, "long"));
}

export function formatPickableDay(date: string): string {
	return `${formatDateCell(date).weekday} ${formatDay(date, "dayMonth")}`;
}

export function formatSentenceDay(date: string): string {
	return formatPickableDay(date).toLowerCase();
}

export function formatOsloDayMonth(epoch: number): string {
	return formatOsloDate(epoch, DATE_PATTERNS.dayMonth);
}

export function formatOsloDayTime(epoch: number): string {
	return `${formatOsloDayMonth(epoch)} kl. ${formatOsloDate(epoch, DATE_PATTERNS.time)}`;
}

export function formatOfferSemesterName(
	{ semester, date }: { semester?: SemesterRef; date: string },
	{ inSentence = false } = {},
): string {
	const { term, year } = semester ?? getDayTerm(date);
	return formatSemesterName(term, year, { inSentence });
}
