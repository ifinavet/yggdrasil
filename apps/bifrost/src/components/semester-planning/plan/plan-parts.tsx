"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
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

export function DateTile({ date, muted = false }: Readonly<{ date: string; muted?: boolean }>) {
	const day = dayOfMonth(date);
	const weekday = formatSemesterDay(date, "weekdayMin");
	if (muted) {
		return (
			<span className="inline-flex w-12 items-baseline justify-center gap-1 rounded-md bg-muted/60 py-0.5 leading-none text-muted-foreground">
				<span className="text-[10px] tracking-wide uppercase">{weekday}</span>
				<span className="text-[13px] font-semibold tabular-nums">{day}</span>
			</span>
		);
	}
	return (
		<span className="inline-flex w-12 shrink-0 flex-col items-center self-start rounded-lg border bg-card py-1 leading-none shadow-xs">
			<span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
				{weekday}
			</span>
			<span className="my-0.5 text-[18px] font-semibold tabular-nums">{day}</span>
			<span className="text-[10.5px] text-muted-foreground">
				{formatSemesterDay(date, "monthShort")}
			</span>
		</span>
	);
}

export function Person({ name, small = false }: Readonly<{ name: string; small?: boolean }>) {
	return (
		<span className={cn("inline-flex items-center gap-2", small && "text-[13px]")}>
			<Avatar aria-hidden className={small ? "size-6" : "size-8"}>
				<AvatarFallback
					className={cn(
						"bg-primary-light font-semibold text-primary",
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

function rowHref(row: PlanRow, linkApplication: boolean) {
	if (linkApplication) return `/semesterplan/soknad/${row._id}`;
	return row.eventId ? `/events/${row.eventId}` : undefined;
}

export function CompanyName({
	row,
	linkApplication,
	stretched = false,
}: Readonly<{
	row: PlanRow;
	linkApplication: boolean;
	stretched?: boolean;
}>) {
	const href = rowHref(row, linkApplication);
	return (
		<span className="inline-flex items-center gap-2">
			{href ? (
				<Link
					href={href}
					className={cn(
						"text-[15px] font-semibold hover:underline",
						stretched && "after:absolute after:inset-0",
					)}
				>
					{row.companyName}
				</Link>
			) : (
				<span className="text-[15px] font-semibold">{row.companyName}</span>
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

export function EventTitle({ event }: Readonly<{ event: PlanEventRow }>) {
	return (
		<span className="inline-flex items-center gap-2">
			<Link href={`/events/${event.eventId}`} className="text-[15px] font-semibold hover:underline">
				{event.title}
			</Link>
			{!event.published && (
				<span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
					Ikke publisert
				</span>
			)}
		</span>
	);
}

export function EventKind({ extraDay }: Readonly<{ extraDay: boolean }>) {
	return (
		<span
			className="inline-flex items-center gap-2 text-[13px] whitespace-nowrap"
			title={extraDay ? "Ikke en tirsdag eller torsdag" : undefined}
		>
			<CalendarDays className="size-4 text-muted-foreground" aria-hidden />
			Arrangement
			{extraDay && <span className="text-muted-foreground">· ikke tirsdag/torsdag</span>}
		</span>
	);
}

export function RemovePlanEventButton({
	planEventId,
	title,
}: Readonly<{ planEventId: Id<"semesterPlanEvents">; title: string }>) {
	const removeEvent = useMutation(api.semesterPlanning.planEvents.mutations.removeEvent);
	const undoableDelete = useUndoableDelete();
	const [pending, setPending] = useState(false);

	const remove = async () => {
		setPending(true);
		try {
			await undoableDelete(`«${title}» er tatt ut av planen`, () => removeEvent({ planEventId }));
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
			aria-label={`Ta «${title}» ut av planen`}
			title="Ta ut av planen"
			className="text-muted-foreground hover:text-foreground"
		>
			<X aria-hidden />
		</Button>
	);
}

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

const PLAN_STATUS_LABELS: Record<ApplicationStatus, string> = {
	confirmed: "Bekreftet",
	offer_sent: "Venter på svar",
	applied: "Tilbud ikke opprettet",
	new_date_requested: "Vil endre dato",
	declined: "Takket nei",
	rejected: "Avslått",
	withdrawn: "Arkivert",
};

export function planStatusLabel(status: ApplicationStatus): string {
	return PLAN_STATUS_LABELS[status];
}

export function PlanStatus({ status }: Readonly<{ status: ApplicationStatus }>) {
	const label = PLAN_STATUS_LABELS[status];
	return (
		<span className="inline-flex items-center gap-2 text-[13px] whitespace-nowrap" title={label}>
			<StatusIcon status={status} />
			{label}
		</span>
	);
}
