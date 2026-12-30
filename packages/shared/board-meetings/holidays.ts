import { gregorianEaster } from "date-easter";
import { addDays, differenceInCalendarDays, parseISO } from "date-fns";
import { toIsoDay } from "../time";

const FIXED_HOLIDAYS: Readonly<Record<string, string>> = {
	"01-01": "1. nyttårsdag",
	"05-01": "1. mai",
	"05-17": "17. mai",
};

const EASTER_HOLIDAYS: Readonly<Record<number, string>> = {
	39: "Kristi himmelfartsdag",
	49: "1. pinsedag",
	50: "2. pinsedag",
};

const PALM_SUNDAY = -7;
const EASTER_MONDAY = 1;
const CHRISTMAS = { first: "12-23", last: "12-31" };

export function addIsoDays(date: string, days: number): string {
	return toIsoDay(addDays(parseISO(date), days));
}

export function getHolidayName(date: string): string | undefined {
	const monthDay = date.slice(5);
	if (monthDay >= CHRISTMAS.first && monthDay <= CHRISTMAS.last) return "juleferien";
	const { year, month, day } = gregorianEaster(Number(date.slice(0, 4)));
	const offset = differenceInCalendarDays(parseISO(date), new Date(year, month - 1, day));
	if (offset >= PALM_SUNDAY && offset <= EASTER_MONDAY) return "påskeuken";
	return FIXED_HOLIDAYS[monthDay] ?? EASTER_HOLIDAYS[offset];
}
