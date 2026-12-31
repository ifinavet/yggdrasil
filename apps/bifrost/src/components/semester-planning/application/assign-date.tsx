"use client";

import { api } from "@workspace/backend/convex/api";
import { formatClosedLabel } from "@workspace/shared/semester/labels";
import { formatDay, toIsoDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Calendar } from "@workspace/ui/components/calendar";
import { ConfirmBox } from "@workspace/ui/components/confirm-box";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { parseISO } from "date-fns";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { DayButtonProps } from "react-day-picker";
import { toast } from "sonner";
import { formatShortDay } from "../format";
import { buildCalendarProps, CALENDAR_BUTTON, CALENDAR_CELL } from "../semester-calendar";
import {
	type Application,
	describeMoveConsequence,
	type SemesterContext,
	useRunMutation,
} from "./model";

const OFFER_STATUSES: ReadonlySet<Application["status"]> = new Set([
	"offer_sent",
	"new_date_requested",
	"confirmed",
]);

function hasReplaceableOffer(application: Application): boolean {
	return OFFER_STATUSES.has(application.status);
}

function useClearDate(applicationId: Application["_id"]) {
	const assignDate = useMutation(api.semesterPlanning.applications.mutations.assignDate);
	const undoableDelete = useUndoableDelete();

	return useCallback(async () => {
		const deletion = await undoableDelete(
			"Datoen er fjernet og arrangementet slettet",
			async () => (await assignDate({ applicationId, date: null })).deletion,
		);
		if (!deletion) toast.success("Datoen er fjernet.");
	}, [applicationId, assignDate, undoableDelete]);
}

export function useAssignDate(
	application: Application,
	companyName: string,
	failureMessage?: string,
) {
	const assignDate = useMutation(api.semesterPlanning.applications.mutations.assignDate);
	const clearDate = useClearDate(application._id);
	const { isPending, run } = useRunMutation();

	const assign = useCallback(
		(date: string | null) =>
			date === null
				? run(clearDate, undefined, failureMessage)
				: run(
						() => assignDate({ applicationId: application._id, date }),
						({ outsideAvailable }) => {
							if (outsideAvailable)
								toast.warning(
									`${companyName} har ikke krysset av ${formatShortDay(date)}. Datoen er valgt likevel.`,
								);
							else toast.success(`${companyName} har fått ${formatShortDay(date)}.`);
						},
						failureMessage,
					),
		[application._id, assignDate, clearDate, companyName, failureMessage, run],
	);

	return { assign, pending: isPending };
}

type DateOption = {
	date: string;
	checked: boolean;
	isRequested: boolean;
	blocker?: { reason: "stengt" | "tatt"; detail: string };
};

export function AssignDatePanel({
	application,
	companyName,
	context,
	requestedDates,
	className,
	onClose,
}: Readonly<{
	application: Application;
	companyName: string;
	context: SemesterContext;
	requestedDates: string[];
	className?: string;
	onClose: () => void;
}>) {
	const { assign } = useAssignDate(application, companyName);
	const [selectedDate, setSelectedDate] = useState<string>();

	const checked = new Set(application.availableDates);
	const requestedDateSet = new Set(requestedDates);
	const options: DateOption[] = context.dates
		.filter((day) => day.date !== application.assignedDate || !hasReplaceableOffer(application))
		.map((day) => ({
			date: day.date,
			checked: checked.has(day.date),
			isRequested: requestedDateSet.has(day.date),
			blocker: getBlockedReason(day.closedLabel, context.companyByDate.get(day.date)),
		}));
	const selectedOption = options.find((option) => option.date === selectedDate);
	const canSelect = selectedOption !== undefined && !selectedOption.blocker;

	return (
		<ConfirmBox
			title={`Velg dato for ${companyName}`}
			description={assignDescription(application)}
			confirmLabel={selectedDate ? `Velg ${formatShortDay(selectedDate)}` : "Velg dato"}
			disabled={!canSelect}
			className={className}
			onClose={onClose}
			onConfirm={() => canSelect && assign(selectedOption.date)}
		>
			<DateCalendar options={options} selectedDate={selectedDate} onPick={setSelectedDate} />

			{selectedOption && !selectedOption.checked && !selectedOption.isRequested && (
				<p role="alert" className="text-sm font-medium text-attention">
					{companyName} har ikke krysset av {formatShortDay(selectedOption.date)}. Du kan velge den
					likevel.
				</p>
			)}
		</ConfirmBox>
	);
}

function assignDescription(application: Application): string {
	if (application.status === "confirmed") return describeMoveConsequence(application);
	if (hasReplaceableOffer(application) && application.assignedDate) {
		return `Tilbudet på ${formatShortDay(application.assignedDate)} slutter å gjelde, og søknaden går tilbake til «Søkt» til du sender nytt tilbud.`;
	}
	return "Velg en dato. Tilbudet lages først når du trykker «Lag tilbud».";
}

function getBlockedReason(
	closedLabel: string | undefined,
	holder: string | undefined,
): DateOption["blocker"] {
	if (closedLabel !== undefined)
		return { reason: "stengt", detail: formatClosedLabel(closedLabel) };
	if (holder) return { reason: "tatt", detail: holder };
	return undefined;
}

const STRIPED =
	"bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] text-muted-foreground";

function getDayClasses(option: DateOption, isPicked: boolean): string {
	if (isPicked) return "border border-primary bg-primary font-semibold text-primary-foreground";
	if (option.blocker) return cn(STRIPED, "line-through decoration-foreground/40");
	if (option.isRequested) {
		return "border-2 border-status-new-date bg-background font-semibold text-foreground hover:bg-muted";
	}
	if (option.checked) {
		return "border border-primary/40 bg-primary-light font-semibold text-primary hover:border-primary";
	}
	return "border border-border bg-background text-foreground hover:bg-muted";
}

function formatDayState(option: DateOption): string {
	if (option.blocker) return `${option.blocker.reason}: ${option.blocker.detail}`;
	if (option.isRequested) return "ønsket av bedriften";
	if (option.checked) return "krysset av av bedriften";
	return "ledig";
}

const DateCalendarContext = createContext<{
	byDate: ReadonlyMap<string, DateOption>;
	selectedDate: string | undefined;
	onPick: (date: string) => void;
}>({ byDate: new Map(), selectedDate: undefined, onPick: () => {} });

function DateCalendar({
	options,
	selectedDate,
	onPick,
}: Readonly<{
	options: DateOption[];
	selectedDate: string | undefined;
	onPick: (date: string) => void;
}>) {
	const dateOptions = useMemo(
		() => new Map(options.map((option) => [option.date, option])),
		[options],
	);
	const context = useMemo(
		() => ({ byDate: dateOptions, selectedDate, onPick }),
		[dateOptions, selectedDate, onPick],
	);
	const first = options[0]?.date;
	const lastOption = options.at(-1)?.date;
	if (first === undefined || lastOption === undefined) {
		return <p className="text-sm text-muted-foreground">Semesteret har ingen datoer.</p>;
	}

	return (
		<DateCalendarContext.Provider value={context}>
			<Calendar
				{...buildCalendarProps(first, lastOption)}
				mode="single"
				selected={selectedDate ? parseISO(selectedDate) : undefined}
				onSelect={(day) => day && onPick(toIsoDay(day))}
				disabled={(day) => {
					const option = dateOptions.get(toIsoDay(day));
					return !option || option.blocker !== undefined;
				}}
				components={{ DayButton: DateCalendarDay }}
			/>
			<Legend />
		</DateCalendarContext.Provider>
	);
}

function DateCalendarDay({
	day,
	modifiers: _modifiers,
	className: _className,
	...props
}: DayButtonProps) {
	const { byDate, selectedDate } = useContext(DateCalendarContext);
	const option = byDate.get(day.isoDate);
	if (!option) {
		return (
			<span aria-hidden className={cn(CALENDAR_CELL, "text-muted-foreground")}>
				{day.date.getDate()}
			</span>
		);
	}
	const isPicked = option.date === selectedDate;
	return (
		<button
			{...props}
			type="button"
			disabled={option.blocker !== undefined}
			aria-pressed={isPicked}
			aria-label={`${capitalize(formatDay(option.date, "longNoYear"))}, ${formatDayState(option)}`}
			title={
				option.blocker
					? `${capitalize(option.blocker.reason)}: ${option.blocker.detail}`
					: undefined
			}
			className={cn(
				CALENDAR_BUTTON,
				"transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed",
				getDayClasses(option, isPicked),
			)}
		>
			{day.date.getDate()}
		</button>
	);
}

function Legend() {
	const renderSwatch = (className: string) => (
		<span aria-hidden className={cn("inline-block size-3.5 rounded-sm border", className)} />
	);
	return (
		<ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
			<li className="flex items-center gap-1.5">
				{renderSwatch("border-primary/40 bg-primary-light")} Krysset av av bedriften
			</li>
			<li className="flex items-center gap-1.5">
				{renderSwatch("border-2 border-status-new-date bg-background")} Ønsket av bedriften
			</li>
			<li className="flex items-center gap-1.5">
				{renderSwatch("border-border bg-background")} Ledig
			</li>
			<li className="flex items-center gap-1.5">
				{renderSwatch(cn(STRIPED, "border-border"))} Stengt eller tatt
			</li>
		</ul>
	);
}
