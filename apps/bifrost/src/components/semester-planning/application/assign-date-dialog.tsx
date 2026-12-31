"use client";

import { api } from "@workspace/backend/convex/api";
import { formatClosedLabel } from "@workspace/shared/semester/labels";
import { formatDay, toIsoDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Calendar } from "@workspace/ui/components/calendar";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { parseISO } from "date-fns";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { DayButtonProps } from "react-day-picker";
import { toast } from "sonner";
import { formatShortDay } from "../format";
import { buildCalendarProps, CALENDAR_CELL } from "../semester-calendar";
import { type Application, moveConsequence, type SemesterContext, useRunMutation } from "./model";

const OFFER_STATUSES: ReadonlySet<Application["status"]> = new Set([
	"offer_sent",
	"new_date_requested",
	"confirmed",
]);

export function hasReplaceableOffer(application: Application): boolean {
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
	const { pending, run } = useRunMutation();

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

	return { assign, pending };
}

type DateOption = {
	date: string;
	checked: boolean;
	requested: boolean;
	blocked?: { reason: "stengt" | "tatt"; detail: string };
};

export function AssignDateDialog({
	open,
	onOpenChange,
	application,
	companyName,
	context,
	requestedDates,
	initialDate,
}: Readonly<{
	open: boolean;
	onOpenChange: (open: boolean) => void;
	application: Application;
	companyName: string;
	context: SemesterContext;
	requestedDates: string[];
	initialDate?: string;
}>) {
	const { assign, pending } = useAssignDate(application, companyName);
	const [picked, setPicked] = useState<string | undefined>(initialDate);
	const [previousInitialDate, setPreviousInitialDate] = useState(initialDate);
	if (initialDate !== previousInitialDate) {
		setPreviousInitialDate(initialDate);
		setPicked(initialDate);
	}

	const checked = new Set(application.availableDates);
	const requested = new Set(requestedDates);
	const options: DateOption[] = context.dates
		.filter((day) => day.date !== application.assignedDate || !hasReplaceableOffer(application))
		.map((day) => ({
			date: day.date,
			checked: checked.has(day.date),
			requested: requested.has(day.date),
			blocked: getBlockedReason(day.closedLabel, context.companyByDate.get(day.date)),
		}));
	const pickedOption = options.find((option) => option.date === picked);

	const close = (next: boolean) => {
		if (!next) setPicked(initialDate);
		onOpenChange(next);
	};

	const submit = async () => {
		if (picked && (await assign(picked))) close(false);
	};

	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Velg dato for {companyName}</DialogTitle>
					<DialogDescription>{assignDescription(application)}</DialogDescription>
				</DialogHeader>

				<DateCalendar options={options} picked={picked} onPick={setPicked} />

				{pickedOption && !pickedOption.checked && !pickedOption.requested && (
					<p role="alert" className="text-sm font-medium text-attention">
						{companyName} har ikke krysset av {formatShortDay(pickedOption.date)}. Du kan velge den
						likevel.
					</p>
				)}

				<DialogFooter>
					<Button type="button" variant="outline" onClick={() => close(false)}>
						Avbryt
					</Button>
					<Button type="button" disabled={!picked || pending} onClick={() => void submit()}>
						{assignLabel(pending, picked)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function assignDescription(application: Application): string {
	if (application.status === "confirmed") return moveConsequence(application);
	if (hasReplaceableOffer(application) && application.assignedDate) {
		return `Tilbudet på ${formatShortDay(application.assignedDate)} slutter å gjelde, og søknaden går tilbake til «Søkt» til du sender nytt tilbud.`;
	}
	return "Velg en dato. Tilbudet lages først når du trykker «Lag tilbud».";
}

function assignLabel(pending: boolean, picked: string | undefined): string {
	if (pending) return "Velger …";
	return picked ? `Velg ${formatShortDay(picked)}` : "Velg dato";
}

function getBlockedReason(
	closedLabel: string | undefined,
	holder: string | undefined,
): DateOption["blocked"] {
	if (closedLabel !== undefined)
		return { reason: "stengt", detail: formatClosedLabel(closedLabel) };
	if (holder) return { reason: "tatt", detail: holder };
	return undefined;
}

const STRIPED =
	"bg-[repeating-linear-gradient(135deg,var(--muted)_0_3px,transparent_3px_6px)] text-muted-foreground";

function getDayClasses(option: DateOption, isPicked: boolean): string {
	if (isPicked) return "border border-primary bg-primary font-semibold text-primary-foreground";
	if (option.blocked) return cn(STRIPED, "line-through decoration-foreground/40");
	if (option.requested) {
		return "border-2 border-status-new-date bg-background font-semibold text-foreground hover:bg-muted";
	}
	if (option.checked) {
		return "border border-primary/40 bg-primary-light font-semibold text-primary hover:border-primary";
	}
	return "border border-border bg-background text-foreground hover:bg-muted";
}

function formatDayState(option: DateOption): string {
	if (option.blocked) return `${option.blocked.reason}: ${option.blocked.detail}`;
	if (option.requested) return "ønsket av bedriften";
	if (option.checked) return "krysset av av bedriften";
	return "ledig";
}

const DateCalendarContext = createContext<{
	byDate: ReadonlyMap<string, DateOption>;
	picked: string | undefined;
	onPick: (date: string) => void;
}>({ byDate: new Map(), picked: undefined, onPick: () => {} });

function DateCalendar({
	options,
	picked,
	onPick,
}: Readonly<{
	options: DateOption[];
	picked: string | undefined;
	onPick: (date: string) => void;
}>) {
	const dateOptions = useMemo(
		() => new Map(options.map((option) => [option.date, option])),
		[options],
	);
	const context = useMemo(
		() => ({ byDate: dateOptions, picked, onPick }),
		[dateOptions, picked, onPick],
	);
	const first = options[0]?.date;
	const last = options.at(-1)?.date;
	if (first === undefined || last === undefined) {
		return <p className="text-sm text-muted-foreground">Semesteret har ingen datoer.</p>;
	}

	return (
		<DateCalendarContext.Provider value={context}>
			<Calendar
				{...buildCalendarProps(
					first,
					last,
					"grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3",
				)}
				mode="single"
				selected={picked ? parseISO(picked) : undefined}
				onSelect={(day) => day && onPick(toIsoDay(day))}
				disabled={(day) => {
					const option = dateOptions.get(toIsoDay(day));
					return !option || option.blocked !== undefined;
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
	const { byDate, picked } = useContext(DateCalendarContext);
	const option = byDate.get(day.isoDate);
	if (!option) {
		return (
			<span aria-hidden className={cn(CALENDAR_CELL, "text-muted-foreground")}>
				{day.date.getDate()}
			</span>
		);
	}
	const isPicked = option.date === picked;
	return (
		<button
			{...props}
			type="button"
			disabled={option.blocked !== undefined}
			aria-pressed={isPicked}
			aria-label={`${capitalize(formatDay(option.date, "longNoYear"))}, ${formatDayState(option)}`}
			title={
				option.blocked
					? `${capitalize(option.blocked.reason)}: ${option.blocked.detail}`
					: undefined
			}
			className={cn(
				CALENDAR_CELL,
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
