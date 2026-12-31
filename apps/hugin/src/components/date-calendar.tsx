"use client";

import { toIsoDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { cn } from "@workspace/ui/lib/utils";
import { format, parseISO } from "date-fns";
import { nb } from "date-fns/locale";
import { type ComponentProps, useMemo } from "react";
import { calculateCalendarMonths } from "@/lib/company-application-format";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";

const HIGHLIGHTED_WEEKDAYS = [2, 4];

type DayButtonProps = ComponentProps<
	NonNullable<NonNullable<ComponentProps<typeof Calendar>["components"]>["DayButton"]>
>;

function getDayClassName(modifiers: DayButtonProps["modifiers"]): string {
	if (modifiers.disabled) return "border-transparent text-muted-foreground/60 disabled:opacity-100";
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
		<Button
			variant={null}
			{...props}
			className={cn(
				"grid h-10 w-full place-items-center rounded-lg border font-normal tabular-nums max-sm:min-w-0",
				getDayClassName(modifiers),
				className,
			)}
		/>
	);
}

export function DateCalendar({
	dates,
	value,
	onChange,
	isInvalid,
	labelledBy,
	describedBy,
	max,
	onBlur,
}: Readonly<{
	dates: readonly string[];
	value: readonly string[];
	onChange: (dates: string[]) => void;
	isInvalid: boolean;
	labelledBy: string;
	describedBy?: string;
	max?: number;
	onBlur?: () => void;
}>) {
	const openDates = useMemo(() => new Set(dates), [dates]);
	const months = useMemo(() => calculateCalendarMonths(dates), [dates]);
	const selectedDates = new Set(value);
	const isLimitReached = max !== undefined && value.length >= max;

	return (
		<fieldset
			aria-labelledby={labelledBy}
			aria-describedby={describedBy}
			onBlur={onBlur}
			className="m-0 min-w-0 border-0 p-0"
		>
			<div className="-mt-2 flex items-center justify-between gap-3 text-caption tabular-nums">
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
					<b className="text-primary">{COPY.dates.chosen(value.length, dates.length)}</b>
				</span>
			</div>

			{months && (
				<div data-invalid={isInvalid || undefined} className="group/dates mt-2">
					<Calendar
						mode="multiple"
						selected={value.map((date) => parseISO(date))}
						onSelect={(days) => {
							const updatedDates = new Set((days ?? []).map(toIsoDay));
							onChange(dates.filter((date) => updatedDates.has(date)));
						}}
						month={months.first}
						numberOfMonths={months.count}
						hideNavigation
						disableNavigation
						showOutsideDays={false}
						ISOWeek
						disabled={(day) => {
							const date = toIsoDay(day);
							return !openDates.has(date) || (isLimitReached && !selectedDates.has(date));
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
							caption_label: "font-semibold text-caption text-muted-foreground",
							weekdays: "grid grid-cols-7 gap-1",
							weekday:
								"text-center font-normal text-xs text-muted-foreground [&:nth-child(2)]:font-semibold [&:nth-child(2)]:text-primary [&:nth-child(4)]:font-semibold [&:nth-child(4)]:text-primary",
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
		<Button
			variant="link"
			size="inline"
			type="button"
			aria-disabled={disabled || undefined}
			onClick={disabled ? undefined : onClick}
			className={cn(
				"min-h-11 px-2 text-caption font-semibold underline",
				disabled && "cursor-default text-muted-foreground no-underline",
			)}
		>
			{children}
		</Button>
	);
}
