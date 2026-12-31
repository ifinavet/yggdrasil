import { convertOreToKroner, formatCount } from "@workspace/shared/products";
import { capitalize } from "@workspace/shared/utils";
import { differenceInCalendarMonths, format, parseISO, startOfMonth } from "date-fns";
import { nb } from "date-fns/locale";
import { COMPANY_APPLICATION_COPY as COPY } from "./company-application-questions";

function stripTrailingDot(text: string): string {
	return text.replace(/\.$/, "");
}

export function calculateCalendarMonths(
	dates: readonly string[],
): { first: Date; count: number } | null {
	const sorted = [...dates].sort((a, b) => a.localeCompare(b));
	const [earliest, latest] = [sorted[0], sorted.at(-1)];
	if (!earliest || !latest) return null;
	const first = startOfMonth(parseISO(earliest));
	return { first, count: differenceInCalendarMonths(parseISO(latest), first) + 1 };
}

export function formatDateCell(date: string): { weekday: string; day: string } {
	const day = parseISO(date);
	return {
		weekday: capitalize(stripTrailingDot(format(day, "EEE", { locale: nb }))),
		day: format(day, "d.", { locale: nb }),
	};
}

export function formatDateList(dates: readonly string[]): string {
	const sorted = [...dates].sort((a, b) => a.localeCompare(b));
	const parts = sorted.map((date, index) => {
		const day = parseISO(date);
		const next = sorted[index + 1];
		const isLastInMonth = next?.slice(0, 7) !== date.slice(0, 7);
		return isLastInMonth
			? `${format(day, "d.")} ${stripTrailingDot(format(day, "MMM", { locale: nb }))}`
			: format(day, "d.");
	});

	if (parts.length <= 1) return parts.join("");
	return `${parts.slice(0, -1).join(", ")} og ${parts.at(-1)}`;
}

export function formatBillingLines(billing: {
	address?: string;
	email?: string;
	reference?: string;
	ehfInvoice?: boolean;
}): string[] {
	return [
		billing.address,
		billing.email,
		billing.reference,
		billing.ehfInvoice ? "Faktura som EHF" : undefined,
	].filter((line): line is string => Boolean(line));
}

export function formatProductDescription(product: {
	maxStudents?: number;
	unitPriceOre?: number;
}): string {
	const size =
		product.maxStudents === undefined
			? COPY.product.uncapped
			: COPY.product.capped(product.maxStudents);
	if (product.unitPriceOre === undefined) return size;
	return `${size} · ${COPY.product.price(formatCount(convertOreToKroner(product.unitPriceOre)))}`;
}
