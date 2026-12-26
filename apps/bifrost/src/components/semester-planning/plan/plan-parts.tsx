"use client";

import { api } from "@workspace/backend/convex/api";
import type { ApplicationStatus } from "@workspace/shared/semester/labels";
import { formatSemesterDay } from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar";
import { Button } from "@workspace/ui/components/button";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { CalendarCheck, CalendarDays, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useState } from "react";
import { toast } from "sonner";
import { dayOfMonth, initials } from "../format";
import { StatusIcon } from "../status-badge";
import type { PlanEventRow, PlanRow } from "./plan-days";

/**
 * A small calendar tile: weekday, day of the month and month, e.g. «TIR 9 feb.». Free and closed
 * days get a compact one-line tile, so the plan stays short.
 */
export function DateTile({ date, muted = false }: Readonly<{ date: string; muted?: boolean }>) {
	const day = dayOfMonth(date);
	const weekday = formatSemesterDay(date, "weekdayMin");
	if (muted) {
		return (
			<span className="inline-flex w-12 items-baseline justify-center gap-1 rounded-md bg-muted/60 py-0.5 text-muted-foreground leading-none">
				<span className="text-[10px] uppercase tracking-wide">{weekday}</span>
				<span className="font-semibold text-[13px] tabular-nums">{day}</span>
			</span>
		);
	}
	return (
		<span className="inline-flex w-12 shrink-0 flex-col items-center self-start rounded-lg border bg-card py-1 leading-none shadow-xs">
			<span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
				{weekday}
			</span>
			<span className="my-0.5 font-semibold text-[18px] tabular-nums">{day}</span>
			<span className="text-[10.5px] text-muted-foreground">
				{formatSemesterDay(date, "monthShort")}
			</span>
		</span>
	);
}

/** A Navet member with their initials, as kontaktperson or medhjelper. */
export function Person({ name, small = false }: Readonly<{ name: string; small?: boolean }>) {
	return (
		<span className={cn("inline-flex items-center gap-2", small && "text-[13px]")}>
			<Avatar aria-hidden className={small ? "size-6" : "size-8"}>
				<AvatarFallback
					className={cn(
						"bg-primary-light font-semibold text-primary dark:bg-muted dark:text-foreground",
						small ? "text-[10px]" : "text-[11.5px]",
					)}
				>
					{initials(name)}
				</AvatarFallback>
			</Avatar>
			<span className="truncate">{name}</span>
		</span>
	);
}

export function PlanTeam({
	team,
}: Readonly<{ team: Pick<PlanRow, "responsibleName" | "helpers" | "orgResponsibleName"> }>) {
	if (!team.responsibleName && !team.orgResponsibleName && team.helpers.length === 0) return null;
	return (
		<div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1.5 border-t pt-2.5">
			{team.responsibleName && <Person name={team.responsibleName} small />}
			{team.helpers.map((helper) => (
				<Person key={helper.userId} name={helper.name} small />
			))}
			{team.orgResponsibleName && <Person name={team.orgResponsibleName} small />}
		</div>
	);
}

/** Where a plan row leads: the application for editors, else the event once it exists. */
function rowHref(row: PlanRow, linkApplication: boolean) {
	if (linkApplication) return `/semesterplan/soknad/${row._id}`;
	return row.eventId ? `/events/${row.eventId}` : undefined;
}

/** The company name, linking editors to the application, and a link to its event once created. */
export function CompanyName({
	row,
	linkApplication,
	stretched = false,
}: Readonly<{
	row: PlanRow;
	linkApplication: boolean;
	/** The link covers the nearest positioned ancestor, so the whole card opens the application. */
	stretched?: boolean;
}>) {
	const href = rowHref(row, linkApplication);
	return (
		<span className="inline-flex items-center gap-2">
			{href ? (
				<Link
					href={href}
					className={cn(
						"font-semibold text-[15px] hover:underline",
						stretched && "after:absolute after:inset-0",
					)}
				>
					{row.companyName}
				</Link>
			) : (
				<span className="font-semibold text-[15px]">{row.companyName}</span>
			)}
			{row.eventId && (
				<Link
					href={`/events/${row.eventId}`}
					title="Åpne arrangementet"
					aria-label={`Åpne arrangementet til ${row.companyName}`}
					className="relative z-10 text-muted-foreground hover:text-foreground"
				>
					<CalendarCheck className="size-4" aria-hidden />
				</Link>
			)}
		</span>
	);
}

/** The title of an event in the plan, linking to the event, with its company underneath. */
export function EventTitle({ event }: Readonly<{ event: PlanEventRow }>) {
	return (
		<span className="inline-flex items-center gap-2">
			<Link href={`/events/${event.eventId}`} className="font-semibold text-[15px] hover:underline">
				{event.title}
			</Link>
			{!event.published && (
				<span className="rounded-full bg-muted px-1.5 py-0.5 font-medium text-[11px] text-muted-foreground">
					Ikke publisert
				</span>
			)}
		</span>
	);
}

/** What stands where an application's status would: this row is an event, not an application. */
export function EventKind({ extraDay }: Readonly<{ extraDay: boolean }>) {
	return (
		<span
			className="inline-flex items-center gap-2 whitespace-nowrap text-[13px]"
			title={extraDay ? "Ikke en tirsdag eller torsdag" : undefined}
		>
			<CalendarDays className="size-4 text-muted-foreground" aria-hidden />
			Arrangement
			{extraDay && <span className="text-muted-foreground">· ikke tirsdag/torsdag</span>}
		</span>
	);
}

/** «Ta ut av planen»: removes the event from the plan. The event itself is kept. */
export function RemovePlanEventButton({ event }: Readonly<{ event: PlanEventRow }>) {
	const removeEvent = useMutation(api.semesterPlanning.planEvents.mutations.removeEvent);
	const undoableDelete = useUndoableDelete();
	const [pending, setPending] = useState(false);

	const remove = async () => {
		setPending(true);
		try {
			await undoableDelete(`«${event.title}» er tatt ut av planen`, () =>
				removeEvent({ planEventId: event._id }),
			);
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke ta arrangementet ut av planen."));
		} finally {
			setPending(false);
		}
	};

	return (
		<Button
			type="button"
			variant="ghost"
			size="icon-sm"
			disabled={pending}
			onClick={() => void remove()}
			aria-label={`Ta «${event.title}» ut av planen`}
			title="Ta ut av planen"
			className="text-muted-foreground hover:text-foreground"
		>
			<X aria-hidden />
		</Button>
	);
}

/**
 * Opens a row's application, or for internal members its event, when the whole row is clicked.
 * Clicks on links inside the row, like the company name or the event icon, keep their own target.
 * Returns nothing for a row with nowhere to go.
 */
export function useOpenApplication(linkApplication: boolean) {
	const router = useRouter();

	return (row: PlanRow) => {
		const href = rowHref(row, linkApplication);
		if (!href) return undefined;
		return (event: MouseEvent<HTMLElement>) => {
			if (event.target instanceof Element && event.target.closest("a")) return;
			router.push(href);
		};
	};
}

/**
 * A plan row's status as a symbol with a short label: a check when the date is confirmed, a clock
 * while the company has not answered, an envelope while no offer is sent, and a calendar with
 * arrows when the company wants another date. The labels say what is going on rather than the
 * editors' status names in STATUS_LABELS on purpose, since the whole organisation reads the
 * Plan; its status filter uses the same words.
 */
const PLAN_STATUS_LABELS: Record<ApplicationStatus, string> = {
	confirmed: "Bekreftet",
	offer_sent: "Venter på svar",
	applied: "Tilbud ikke opprettet",
	new_date_requested: "Vil endre dato",
	declined: "Takket nei",
	rejected: "Avslått",
	withdrawn: "Arkivert",
};

/** The Plan's wording for a status, also used by its status filter. */
export function planStatusLabel(status: ApplicationStatus): string {
	return PLAN_STATUS_LABELS[status];
}

export function PlanStatus({ status }: Readonly<{ status: ApplicationStatus }>) {
	const label = PLAN_STATUS_LABELS[status];
	return (
		<span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px]" title={label}>
			<StatusIcon status={status} />
			{label}
		</span>
	);
}
