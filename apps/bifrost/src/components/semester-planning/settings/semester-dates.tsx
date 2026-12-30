"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { formatClosedLabel } from "@workspace/shared/semester/labels";
import { formatDay, toIsoDay } from "@workspace/shared/time";
import { capitalize, getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import { FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { format, parseISO } from "date-fns";
import { createContext, useContext, useMemo, useState } from "react";
import type { DayButtonProps, MonthProps } from "react-day-picker";
import { toast } from "sonner";
import { formatShortDay } from "../format";
import { buildCalendarProps, CALENDAR_CELL } from "../semester-calendar";

type SemesterDate = Doc<"semesterDates">;

const OPEN_DATE =
	"border border-border bg-background font-semibold text-foreground hover:border-foreground/40 hover:bg-muted";

const CLOSED_DATE =
	"bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] font-medium text-muted-foreground line-through decoration-foreground/40 hover:bg-muted";

const SemesterDatesContext = createContext<{
	byDate: ReadonlyMap<string, SemesterDate>;
	locked: boolean;
	openDate: string | null;
	setOpenDate: (date: string | null) => void;
}>({ byDate: new Map(), locked: true, openDate: null, setOpenDate: () => {} });

export function SemesterDates({
	dates,
	locked,
}: Readonly<{ dates: SemesterDate[]; locked: boolean }>) {
	const [openDate, setOpenDate] = useState<string | null>(null);
	const semesterDatesByDate = useMemo(
		() => new Map(dates.map((date) => [date.date, date])),
		[dates],
	);
	const context = useMemo(
		() => ({ byDate: semesterDatesByDate, locked, openDate, setOpenDate }),
		[semesterDatesByDate, locked, openDate],
	);
	const sorted = [...semesterDatesByDate.keys()].sort((a, b) => a.localeCompare(b));
	const first = sorted[0];
	const last = sorted.at(-1);
	if (first === undefined || last === undefined) return null;

	return (
		<SemesterDatesContext.Provider value={context}>
			<Calendar
				{...buildCalendarProps(
					first,
					last,
					"grid grid-cols-[repeat(auto-fill,minmax(min(15.5rem,100%),1fr))] gap-4",
				)}
				mode="single"
				selected={openDate ? parseISO(openDate) : undefined}
				onSelect={(day) => setOpenDate(day ? toIsoDay(day) : null)}
				disabled={(day) => locked || !semesterDatesByDate.has(toIsoDay(day))}
				components={{ DayButton: DateButton, Month: MonthWithClosedDates }}
			/>
		</SemesterDatesContext.Provider>
	);
}

function MonthWithClosedDates({
	calendarMonth,
	displayIndex: _displayIndex,
	children,
	...props
}: MonthProps) {
	const { byDate } = useContext(SemesterDatesContext);
	const month = format(calendarMonth.date, "yyyy-MM");
	const closed = [...byDate.values()]
		.filter((day) => day.date.startsWith(month) && day.closedLabel !== undefined)
		.sort((a, b) => a.date.localeCompare(b.date));

	return (
		<div {...props}>
			{children}
			{closed.length > 0 && (
				<ul className="mt-2 grid gap-0.5 text-xs leading-snug text-muted-foreground">
					{closed.map((day) => (
						<li key={day._id} className="flex gap-1.5">
							<span className="shrink-0 tabular-nums">
								{capitalize(formatDay(day.date, "weekdayDay"))}
							</span>
							<span className="min-w-0 truncate text-foreground/80">
								{formatClosedLabel(day.closedLabel ?? "")}
							</span>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}

function DateButton({
	day,
	modifiers: _modifiers,
	className: _className,
	...props
}: DayButtonProps) {
	const { byDate } = useContext(SemesterDatesContext);
	const semesterDate = byDate.get(day.isoDate);
	if (!semesterDate) {
		return (
			<span aria-hidden className={cn(CALENDAR_CELL, "text-muted-foreground")}>
				{day.date.getDate()}
			</span>
		);
	}
	return <DateCell day={semesterDate} buttonProps={props} />;
}

function formatDateState(isClosed: boolean, reason: string | undefined): string {
	if (!isClosed) return "åpen";
	return reason ? `stengt: ${reason}` : "stengt";
}

function formatSavedMessage(dayName: string, label: string | null, wasClosed: boolean): string {
	if (label === null) return `${capitalize(dayName)} er åpnet igjen.`;
	if (wasClosed) return `Grunnen for ${dayName} er lagret.`;
	const reason = label.trim();
	const suffix = reason ? ` («${reason}»)` : "";
	return `${capitalize(dayName)} er stengt${suffix}.`;
}

function DateCell({
	day,
	buttonProps,
}: Readonly<{
	day: SemesterDate;
	buttonProps: Omit<DayButtonProps, "day" | "modifiers">;
}>) {
	const { locked, openDate, setOpenDate } = useContext(SemesterDatesContext);
	const setDateClosed = useMutation(api.semesterPlanning.semesters.mutations.setDateClosed);
	const [label, setLabel] = useState("");
	const [error, setError] = useState<string>();
	const [saving, setSaving] = useState<"close" | "open">();
	const open = openDate === day.date;
	const isClosed = day.closedLabel !== undefined;
	const fullDay = capitalize(formatDay(day.date, "longNoYear"));
	const reasonText = day.closedLabel?.trim();
	const state = formatDateState(isClosed, reasonText);

	const setOpen = (next: boolean) => {
		if (next) setLabel(day.closedLabel ?? "");
		setError(undefined);
		setOpenDate(next ? day.date : null);
	};

	async function save(next: string | null) {
		const dayName = formatShortDay(day.date);
		setSaving(next === null ? "open" : "close");
		setError(undefined);
		try {
			await setDateClosed({ dateId: day._id, label: next });
			toast.success(formatSavedMessage(dayName, next, isClosed));
			setOpenDate(null);
		} catch (error_) {
			setError(getConvexErrorMessage(error_, "Kunne ikke endre datoen. Prøv igjen."));
		} finally {
			setSaving(undefined);
		}
	}

	const unchanged = isClosed && label.trim() === (day.closedLabel ?? "");

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					{...buttonProps}
					type="button"
					disabled={locked}
					title={isClosed ? formatClosedLabel(day.closedLabel ?? "") : undefined}
					aria-label={`${fullDay}, ${state}`}
					className={cn(
						CALENDAR_CELL,
						"transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:hover:bg-transparent",
						isClosed ? CLOSED_DATE : OPEN_DATE,
						open && "ring-2 ring-foreground/70",
					)}
				>
					{Number(day.date.slice(8))}
				</button>
			</PopoverTrigger>
			<PopoverContent align="center" className="w-72">
				<form
					className="grid gap-3"
					onSubmit={(event) => {
						event.preventDefault();
						void save(label);
					}}
				>
					<div>
						<p className="text-sm font-semibold">{isClosed ? "Stengt dato" : "Steng dato"}</p>
						<p className="text-xs text-muted-foreground">{fullDay}</p>
					</div>
					<div className="grid gap-1.5">
						<label htmlFor={`reason-${day._id}`} className="text-sm font-medium">
							Intern grunn (valgfritt)
						</label>
						<Input
							id={`reason-${day._id}`}
							autoFocus
							value={label}
							onChange={(event) => setLabel(event.target.value)}
							aria-invalid={error !== undefined}
						/>
					</div>
					<FieldError>{error}</FieldError>
					{isClosed ? (
						<div className="flex justify-between gap-2">
							<Button
								type="button"
								variant="outline"
								size="sm"
								disabled={saving !== undefined}
								onClick={() => void save(null)}
							>
								{saving === "open" ? "Åpner …" : "Åpne igjen"}
							</Button>
							<Button type="submit" size="sm" disabled={saving !== undefined || unchanged}>
								{saving === "close" ? "Lagrer …" : "Lagre"}
							</Button>
						</div>
					) : (
						<div className="flex justify-end gap-2">
							<Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
								Avbryt
							</Button>
							<Button type="submit" size="sm" disabled={saving !== undefined}>
								{saving === "close" ? "Stenger …" : "Steng"}
							</Button>
						</div>
					)}
				</form>
			</PopoverContent>
		</Popover>
	);
}
