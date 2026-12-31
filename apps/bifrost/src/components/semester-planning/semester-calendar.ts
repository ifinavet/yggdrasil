import { capitalize } from "@workspace/shared/utils";
import { differenceInCalendarMonths, format, parseISO } from "date-fns";
import { nb } from "date-fns/locale";

export const CALENDAR_CELL =
	"grid h-9 max-sm:h-11 w-full place-items-center rounded-md text-caption tabular-nums";

export const CALENDAR_BUTTON = `${CALENDAR_CELL} relative max-sm:before:absolute max-sm:before:inset-y-0 max-sm:before:left-1/2 max-sm:before:w-11 max-sm:before:-translate-x-1/2`;

export const MONTH_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(15.5rem,100%),1fr))] gap-4";

export function buildCalendarProps(firstDate: string, lastDate: string) {
	const firstDay = parseISO(firstDate);
	return {
		month: firstDay,
		numberOfMonths: differenceInCalendarMonths(parseISO(lastDate), firstDay) + 1,
		hideNavigation: true,
		disableNavigation: true,
		showOutsideDays: false,
		ISOWeek: true,
		formatters: {
			formatCaption: (month: Date) => capitalize(format(month, "LLLL", { locale: nb })),
			formatWeekdayName: (weekday: Date) => format(weekday, "EEEEE", { locale: nb }),
		},
		className: "w-full bg-transparent p-0",
		classNames: {
			root: "w-full",
			months: MONTH_GRID,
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
