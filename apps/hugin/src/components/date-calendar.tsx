"use client";

import { toIsoDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Calendar } from "@workspace/ui/components/calendar";
import { cn } from "@workspace/ui/lib/utils";
import { format, parseISO } from "date-fns";
import { nb } from "date-fns/locale";
import { type ComponentProps, useMemo } from "react";
import { FOCUS_RING, linkClass } from "@/components/form-controls";
import { calendarMonths } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";

const HIGHLIGHTED_WEEKDAYS = [2, 4];

type DayButtonProps = ComponentProps<
	NonNullable<NonNullable<ComponentProps<typeof Calendar>["components"]>["DayButton"]>
>;

function dayTone(modifiers: DayButtonProps["modifiers"]): string {
	if (modifiers.disabled) return "cursor-default border-transparent text-muted-foreground/60";
	if (modifiers.selected) return "border-primary bg-primary font-semibold text-primary-foreground";
	return cn(
		"cursor-pointer font-semibold group-data-[invalid=true]/dates:border-destructive",
		modifiers.highlighted
			? "border-primary/35 bg-primary-light text-primary hover:border-primary dark:bg-accent dark:text-accent-foreground"
			: "border-input bg-card hover:border-foreground/40",
	);
}

function DayButton({ day, modifiers, className, ...props }: DayButtonProps) {
	return (
		<button
			{...props}
			className={cn(
				"grid h-10 w-full place-items-center rounded-lg border text-[14px] tabular-nums transition-[background-color,border-color,color] duration-150",
				FOCUS_RING,
				dayTone(modifiers),
				className,
			)}
		/>
	);
}

export function DateCalendar({
	dates,
	value,
	onChange,
	invalid,
	labelledBy,
	describedBy,
	max,
	onBlur,
}: Readonly<{
	dates: readonly string[];
	value: readonly string[];
	onChange: (dates: string[]) => void;
	invalid: boolean;
	labelledBy: string;
	describedBy?: string;
	max?: number;
	onBlur?: () => void;
}>) {
	const open = useMemo(() => new Set(dates), [dates]);
	const months = useMemo(() => calendarMonths(dates), [dates]);
	const chosen = new Set(value);
	const atLimit = max !== undefined && value.length >= max;

	return (
		<fieldset
			aria-labelledby={labelledBy}
			aria-describedby={describedBy}
			onBlur={onBlur}
			className="m-0 min-w-0 border-0 p-0"
		>
			<div className="-mt-2 flex items-center justify-between gap-3 text-[13px] tabular-nums">
				<div className="-ml-2 flex">
					{max === undefined && (
						<DateAction
							disabled={value.length === dates.length}
							onClick={() => onChange([...dates])}
						>
							{COPY.dates.selectAll}
						</DateAction>
					)}
					<DateAction disabled={value.length === 0} onClick={() => onChange([])}>
						{COPY.dates.clear}
					</DateAction>
				</div>
				<span aria-live="polite">
					<b className="text-primary dark:text-primary-foreground">
						{COPY.dates.chosen(value.length, dates.length)}
					</b>
				</span>
			</div>

			{months && (
				<div data-invalid={invalid || undefined} className="group/dates mt-2">
					<Calendar
						mode="multiple"
						selected={value.map((date) => parseISO(date))}
						onSelect={(days) => {
							const next = new Set((days ?? []).map(toIsoDay));
							onChange(dates.filter((date) => next.has(date)));
						}}
						month={months.first}
						numberOfMonths={months.count}
						hideNavigation
						disableNavigation
						showOutsideDays={false}
						ISOWeek
						locale={nb}
						disabled={(day) => {
							const date = toIsoDay(day);
							return !open.has(date) || (atLimit && !chosen.has(date));
						}}
						modifiers={{ highlighted: { dayOfWeek: HIGHLIGHTED_WEEKDAYS } }}
						formatters={{
							formatCaption: (month) => capitalize(format(month, "LLLL yyyy", { locale: nb })),
							formatWeekdayName: (weekday) => capitalize(format(weekday, "EEEEEE", { locale: nb })),
						}}
						components={{ DayButton }}
						className="w-full bg-transparent p-0"
						classNames={{
							root: "w-full",
							months: "grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4",
							month: "flex flex-col gap-2 rounded-xl border border-border bg-card p-3",
							month_caption: "mb-1",
							caption_label: "font-semibold text-[13.5px] text-muted-foreground",
							weekdays: "grid grid-cols-7 gap-1",
							weekday:
								"text-center font-normal text-[12px] text-muted-foreground [&:nth-child(2)]:font-semibold [&:nth-child(2)]:text-primary [&:nth-child(4)]:font-semibold [&:nth-child(4)]:text-primary dark:[&:nth-child(2)]:text-primary-foreground dark:[&:nth-child(4)]:text-primary-foreground",
							week: "mt-1 grid grid-cols-7 gap-1",
							day: "p-0",
						}}
					/>
				</div>
			)}
		</fieldset>
	);
}

function DateAction({
	disabled,
	onClick,
	children,
}: Readonly<{ disabled: boolean; onClick: () => void; children: string }>) {
	return (
		<button
			type="button"
			aria-disabled={disabled || undefined}
			onClick={disabled ? undefined : onClick}
			className={cn(
				linkClass,
				FOCUS_RING,
				"min-h-11 rounded-lg px-2 text-[13px] font-semibold whitespace-nowrap",
				disabled && "cursor-default text-muted-foreground no-underline dark:text-muted-foreground",
			)}
		>
			{children}
		</button>
	);
}
