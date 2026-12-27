"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterDay, hasSemesterEnded } from "@workspace/shared/time";
import { Panel } from "@workspace/ui/components/products/panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import { type ReactNode, useState } from "react";
import { AddPlanEventButton } from "./plan/add-plan-event";
import { PlanCards } from "./plan/plan-cards";
import {
	buildPlanDays,
	filterPlanDays,
	NO_FILTER,
	type PlanDay,
	type PlanEventRow,
	type PlanFilter,
} from "./plan/plan-days";
import { PlanTable } from "./plan/plan-table";
import { PlanToolbar } from "./plan/plan-toolbar";
import { SemesterActions } from "./semester-actions";
import type { SemesterOption } from "./semester-options";

export function PlanTab({
	option: { year, term, semester },
	canEdit,
}: Readonly<{ option: SemesterOption; canEdit: boolean }>) {
	const past = hasSemesterEnded({ year, term }, Date.now());
	const ofSemester = semester ? { semesterId: semester._id } : "skip";
	const [filter, setFilter] = useState<PlanFilter>(NO_FILTER);
	const details = useQuery(api.semesterPlanning.semesters.queries.get, ofSemester);
	const rows = useQuery(api.semesterPlanning.applications.queries.getPlan, ofSemester);
	const plannedEvents = useQuery(
		api.semesterPlanning.planEvents.queries.listForSemester,
		past ? "skip" : ofSemester,
	);
	const pastEvents = useQuery(
		api.semesterPlanning.planEvents.queries.listPast,
		past ? { year, term } : "skip",
	);
	const events: PlanEventRow[] | undefined = past ? pastEvents : plannedEvents;
	const applications = useQuery(
		api.semesterPlanning.applications.queries.listForSemester,
		canEdit ? ofSemester : "skip",
	);

	const loading =
		!events || (semester !== undefined && (!details || !rows || (canEdit && !applications)));
	const dates = details?.dates ?? [];
	const days = loading ? [] : buildPlanDays(dates, rows ?? [], applications, events);
	const shown = filterPlanDays(past ? days.filter((day) => day.kind !== "free") : days, filter);
	const hasApplications = !past || !!rows?.length;
	const editable = canEdit && !past && semester !== undefined && semester.status !== "closed";

	return (
		<div className="grid min-w-0 gap-4">
			<SemesterActions>
				<PlanToolbar
					rows={[...(rows ?? []), ...(events ?? [])]}
					filter={filter}
					onFilterChange={setFilter}
					hasStatuses={hasApplications}
				/>
				{editable && <AddPlanEventButton semester={semester} />}
			</SemesterActions>

			{loading ? (
				<Skeleton className="h-96 w-full rounded-lg" />
			) : (
				<PlanBody
					past={past}
					hasDates={dates.length > 0}
					hasEntries={!!rows?.length || events.length > 0}
					deadline={semester?.applicationDeadline}
					days={shown}
					showContactDetails={canEdit && hasApplications}
					editable={editable}
				/>
			)}
		</div>
	);
}

function EmptyState({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
	return (
		<Panel className="px-4 py-14 text-center">
			<p className="text-base font-semibold">{title}</p>
			<p className="mt-1.5 mb-4 text-[13.5px] text-muted-foreground">{children}</p>
		</Panel>
	);
}

function PlanBody({
	past,
	hasDates,
	hasEntries,
	deadline,
	days,
	showContactDetails,
	editable,
}: Readonly<{
	past: boolean;
	hasDates: boolean;
	hasEntries: boolean;
	deadline: string | undefined;
	days: PlanDay[];
	showContactDetails: boolean;
	editable: boolean;
}>) {
	if (past && !hasEntries) {
		return (
			<EmptyState title="Ingen arrangementer dette semesteret">
				Kalenderen har ingen arrangementer i denne perioden.
			</EmptyState>
		);
	}

	if (!past && !hasDates) {
		return (
			<EmptyState title="Ingen datoer ennå">
				Planen fylles ut når semesteret har fått første og siste dato.
			</EmptyState>
		);
	}

	return (
		<>
			{!hasEntries && (
				<EmptyState title="Ingen søknader eller arrangementer ennå">
					Alle datoene under er ledige.
					{deadline && ` Søknadsfrist ${formatSemesterDay(deadline, "long")}.`}
					{editable && " Arrangementer som allerede er i kalenderen kan legges til i planen."}
				</EmptyState>
			)}

			<section aria-label="Semesterplan" className="min-w-0">
				<Panel className="overflow-hidden">
					{days.length === 0 ? (
						<p className="px-4 py-10 text-center text-sm text-muted-foreground">
							Ingen datoer passer filteret.
						</p>
					) : (
						<>
							<div className="hidden overflow-x-auto md:block">
								<PlanTable days={days} showContactDetails={showContactDetails} canEdit={editable} />
							</div>
							<div className="md:hidden">
								<PlanCards days={days} showContactDetails={showContactDetails} canEdit={editable} />
							</div>
						</>
					)}
				</Panel>
			</section>
		</>
	);
}
