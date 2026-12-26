import { capitalize } from "@workspace/shared/utils";
import { differenceInCalendarMonths, format, parse } from "date-fns";
import { nb } from "date-fns/locale";

const ISO_DAY = "yyyy-MM-dd";

export const CALENDAR_CELL =
	"grid h-9 w-full place-items-center rounded-md text-[13px] tabular-nums";

export function toCalendarDay(date: string): Date {
	return parse(date, ISO_DAY, new Date());
}

export function toSemesterDay(day: Date): string {
	return format(day, ISO_DAY);
}

export function semesterCalendarProps(first: string, last: string, monthsClassName: string) {
	const firstDay = toCalendarDay(first);
	return {
		month: firstDay,
		numberOfMonths: differenceInCalendarMonths(toCalendarDay(last), firstDay) + 1,
		hideNavigation: true,
		disableNavigation: true,
		showOutsideDays: false,
		ISOWeek: true,
		locale: nb,
		formatters: {
			formatCaption: (month: Date) => capitalize(format(month, "LLLL", { locale: nb })),
			formatWeekdayName: (weekday: Date) => format(weekday, "EEEEE", { locale: nb }),
		},
		className: "w-full bg-transparent p-0",
		classNames: {
			root: "w-full",
			months: monthsClassName,
			month: "rounded-xl border bg-background/60 p-3 shadow-xs",
			month_caption: "mb-2 border-b pb-2",
			caption_label: "font-semibold text-sm",
			month_grid: "w-full table-fixed border-separate border-spacing-0.5",
			weekdays: "",
			weekday: "pb-1 font-medium text-muted-foreground text-xs",
			week: "",
			day: "p-0",
			today: "",
			disabled: "",
			outside: "",
		},
	};
}
