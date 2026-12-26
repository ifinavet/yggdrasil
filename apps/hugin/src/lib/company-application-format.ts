import { oreToKroner } from "@workspace/shared/products";
import { formatNok } from "@workspace/shared/semester/prices";
import { capitalize } from "@workspace/shared/utils";
import { differenceInCalendarMonths, format, parse, startOfMonth } from "date-fns";
import { nb } from "date-fns/locale";
import { COMPANY_APPLICATION_COPY as COPY } from "./company-application-questions";

const ISO_DAY = "yyyy-MM-dd";

export function calendarDay(date: string): Date {
	return parse(date, ISO_DAY, new Date());
}

export function semesterDay(day: Date): string {
	return format(day, ISO_DAY);
}

function withoutDot(text: string): string {
	return text.replace(/\.$/, "");
}

export function calendarMonths(dates: readonly string[]): { first: Date; count: number } | null {
	const sorted = [...dates].sort((a, b) => a.localeCompare(b));
	const [earliest, latest] = [sorted[0], sorted.at(-1)];
	if (!earliest || !latest) return null;
	const first = startOfMonth(calendarDay(earliest));
	return { first, count: differenceInCalendarMonths(calendarDay(latest), first) + 1 };
}

export function dateCellParts(date: string): { weekday: string; day: string } {
	const day = calendarDay(date);
	return {
		weekday: capitalize(withoutDot(format(day, "EEE", { locale: nb }))),
		day: format(day, "d.", { locale: nb }),
	};
}

export function dayAndMonth(date: string): string {
	return format(calendarDay(date), "d. MMMM", { locale: nb });
}

export function fullDate(date: string): string {
	return format(calendarDay(date), "d. MMMM yyyy", { locale: nb });
}

export function compactDateList(dates: readonly string[]): string {
	const sorted = [...dates].sort((a, b) => a.localeCompare(b));
	const parts = sorted.map((date, index) => {
		const day = calendarDay(date);
		const next = sorted[index + 1];
		const lastInMonth = next?.slice(0, 7) !== date.slice(0, 7);
		return lastInMonth
			? `${format(day, "d.")} ${withoutDot(format(day, "MMM", { locale: nb }))}`
			: format(day, "d.");
	});

	if (parts.length <= 1) return parts.join("");
	return `${parts.slice(0, -1).join(", ")} og ${parts.at(-1)}`;
}

export function studentRange(min: number, max: number): string {
	return min === max ? String(max) : `${min}–${max}`;
}

export function billingLines(billing: {
	email?: string;
	details?: string;
	ehfInvoice?: boolean;
}): string[] {
	return [
		billing.email,
		billing.details,
		billing.ehfInvoice ? "Faktura som EHF" : undefined,
	].filter((line): line is string => Boolean(line));
}

export function productDescription(product: {
	maxStudents?: number;
	unitPriceOre?: number;
}): string {
	const size =
		product.maxStudents === undefined
			? COPY.product.uncapped
			: COPY.product.capped(product.maxStudents);
	if (product.unitPriceOre === undefined) return size;
	return `${size} · ${COPY.product.price(formatNok(oreToKroner(product.unitPriceOre)))}`;
}
