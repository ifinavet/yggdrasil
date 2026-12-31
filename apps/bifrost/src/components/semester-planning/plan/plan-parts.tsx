"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import type { ApplicationStatus } from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { formatInitials, getConvexErrorMessage } from "@workspace/shared/utils";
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
import { getDayOfMonth } from "../format";
import { StatusIcon } from "../status-badge";
import type { PlanEventRow, PlanRow } from "./plan-days";

export function DateTile({ date, isMuted = false }: Readonly<{ date: string; isMuted?: boolean }>) {
	const day = getDayOfMonth(date);
	const weekday = formatDay(date, "weekdayMin");
	if (isMuted) {
		return (
			<span className="inline-flex w-12 items-baseline justify-center gap-1 rounded-md bg-muted/60 py-0.5 leading-none text-muted-foreground">
				<span className="text-xs tracking-wide uppercase">{weekday}</span>
				<span className="text-caption font-semibold tabular-nums">{day}</span>
			</span>
		);
	}
	return (
		<span className="inline-flex w-12 shrink-0 flex-col items-center self-start rounded-lg border bg-card py-1 leading-none shadow-xs">
			<span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
				{weekday}
			</span>
			<span className="my-0.5 text-lg font-semibold tabular-nums">{day}</span>
			<span className="text-xs text-muted-foreground">{formatDay(date, "monthShort")}</span>
		</span>
	);
}

export function Person({ name, small = false }: Readonly<{ name: string; small?: boolean }>) {
	return (
		<span className={cn("inline-flex items-center gap-2", small && "text-caption")}>
			<Avatar aria-hidden className={small ? "size-6" : "size-8"}>
				<AvatarFallback className="bg-primary-light text-xs font-semibold text-primary">
					{formatInitials(name)}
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

function buildRowHref(row: PlanRow, linkApplication: boolean) {
	if (linkApplication) return `/semesterplan/soknad/${row._id}`;
	return row.eventId ? `/events/${row.eventId}` : undefined;
}

export function CompanyName({
	row,
	linkApplication,
	isStretched = false,
}: Readonly<{
	row: PlanRow;
	linkApplication: boolean;
	isStretched?: boolean;
}>) {
	const href = buildRowHref(row, linkApplication);
	return (
		<span className="inline-flex items-center gap-2">
			{href ? (
				<Link
					href={href}
					className={cn(
						"text-base font-semibold hover:underline",
						isStretched && "after:absolute after:inset-0",
					)}
				>
					{row.companyName}
				</Link>
			) : (
				<span className="text-base font-semibold">{row.companyName}</span>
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
			<Link href={`/events/${event.eventId}`} className="text-base font-semibold hover:underline">
				{event.title}
			</Link>
			{!event.published && (
				<span className="rounded-full bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
					Ikke publisert
				</span>
			)}
		</span>
	);
}

export function EventKind({ isExtraDay }: Readonly<{ isExtraDay: boolean }>) {
	return (
		<span
			className="inline-flex items-center gap-2 text-caption whitespace-nowrap"
			title={isExtraDay ? "Ikke en tirsdag eller torsdag" : undefined}
		>
			<CalendarDays className="size-4 text-muted-foreground" aria-hidden />
			Arrangement
			{isExtraDay && <span className="text-muted-foreground">· ikke tirsdag/torsdag</span>}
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
			toast.error(getConvexErrorMessage(error, "Kunne ikke ta arrangementet ut av planen."));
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
		const href = buildRowHref(row, linkApplication);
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

export function formatPlanStatusLabel(status: ApplicationStatus): string {
	return PLAN_STATUS_LABELS[status];
}

export function PlanStatus({ status }: Readonly<{ status: ApplicationStatus }>) {
	const label = PLAN_STATUS_LABELS[status];
	return (
		<span className="inline-flex items-center gap-2 text-caption whitespace-nowrap" title={label}>
			<StatusIcon status={status} />
			{label}
		</span>
	);
}
