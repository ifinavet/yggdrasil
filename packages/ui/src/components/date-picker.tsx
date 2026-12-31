"use client";

import { formatDay, toIsoDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import { parseISO } from "date-fns";
import { nb } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";
import type { Matcher } from "react-day-picker";

const PAST_YEAR_COUNT = 10;
const FUTURE_YEAR_COUNT = 5;

export function DatePicker({
	id,
	value,
	onChange,
	onBlur,
	disabled,
	"aria-invalid": invalid,
	"aria-describedby": describedBy,
	disabledDays,
	futureYearCount = FUTURE_YEAR_COUNT,
}: Readonly<{
	id: string;
	value: string;
	onChange: (value: string) => void;
	onBlur?: () => void;
	disabled?: boolean;
	"aria-invalid"?: boolean;
	"aria-describedby"?: string;
	disabledDays?: Matcher | Matcher[];
	futureYearCount?: number;
}>) {
	const [open, setOpen] = useState(false);
	const selected = value ? parseISO(value) : undefined;
	const currentYear = new Date().getFullYear();
	const startMonth = new Date(Math.min(currentYear - PAST_YEAR_COUNT, selected?.getFullYear() ?? currentYear), 0);
	const endMonth = new Date(Math.max(currentYear + futureYearCount, selected?.getFullYear() ?? currentYear), 11);

	return (
		<Popover
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) onBlur?.();
			}}
		>
			<PopoverTrigger asChild>
				<Button
					id={id}
					type="button"
					variant="outline"
					disabled={disabled}
					aria-invalid={invalid}
					aria-describedby={describedBy}
					className={cn(
						"w-full justify-start gap-2 px-3 font-normal tabular-nums",
						!selected && "text-muted-foreground",
					)}
				>
					<CalendarIcon className="text-muted-foreground" />
					{selected ? formatDay(value, "numeric") : "Velg dato"}
				</Button>
			</PopoverTrigger>
			<PopoverContent className="w-auto p-0" align="start">
				<Calendar
					mode="single"
					ISOWeek
					locale={nb}
					captionLayout="dropdown"
					startMonth={startMonth}
					endMonth={endMonth}
					selected={selected}
					defaultMonth={selected}
					disabled={disabledDays}
					onSelect={(date) => {
						if (!date) return;
						onChange(toIsoDay(date));
						setOpen(false);
					}}
				/>
			</PopoverContent>
		</Popover>
	);
}
