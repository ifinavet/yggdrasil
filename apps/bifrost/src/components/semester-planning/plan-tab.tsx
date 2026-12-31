"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { formatDay, hasSemesterEnded } from "@workspace/shared/time";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Panel } from "@workspace/ui/components/panel";
import { useQuery } from "convex/react";
import { useState } from "react";
import { AddPlanEventButton } from "./plan/add-plan-event";
import { PlanCards } from "./plan/plan-cards";
import {
	buildPlanDays,
	filterPlanDays,
	NO_FILTER,
	type PlanDay,
	type PlanFilter,
} from "./plan/plan-days";
import { PlanTable } from "./plan/plan-table";
import { PlanToolbar } from "./plan/plan-toolbar";
import { SemesterActions } from "./semester-actions";

export function PlanTab({
	semester,
	canEdit,
}: Readonly<{ semester: Doc<"semesters">; canEdit: boolean }>) {
	const hasEnded = hasSemesterEnded(semester, Date.now());
	const semesterArgs = { semesterId: semester._id };
	const [filter, setFilter] = useState<PlanFilter>(NO_FILTER);
	const details = useQuery(api.semesterPlanning.semesters.queries.get, semesterArgs);
	const rows = useQuery(api.semesterPlanning.applications.queries.getPlan, semesterArgs);
	const events = useQuery(api.semesterPlanning.planEvents.queries.listForSemester, semesterArgs);
	const applications = useQuery(
		api.semesterPlanning.applications.queries.listForSemester,
		canEdit ? semesterArgs : "skip",
	);

	const isLoading = !events || !details || !rows || (canEdit && !applications);
	const dates = details?.dates ?? [];
	const days = isLoading ? [] : buildPlanDays(dates, rows, applications, events);
	const shown = filterPlanDays(hasEnded ? days.filter((day) => day.kind !== "free") : days, filter);
	const hasApplications = !hasEnded || !!rows?.length;
	const isEditable = canEdit && !hasEnded && semester.status !== "closed";

	return (
		<div className="grid min-w-0 gap-4">
			<SemesterActions>
				<PlanToolbar
					rows={[...(rows ?? []), ...(events ?? [])]}
					filter={filter}
					onFilterChange={setFilter}
					hasStatuses={hasApplications}
				/>
				{isEditable && <AddPlanEventButton semester={semester} />}
			</SemesterActions>

			{isLoading ? (
				<LoadingRegion label="Laster planen">
					<ListSkeleton rows={6} />
				</LoadingRegion>
			) : (
				<PlanBody
					hasEnded={hasEnded}
					hasEntries={!!rows?.length || events.length > 0}
					deadline={semester.applicationDeadline}
					days={shown}
					showContactDetails={canEdit && hasApplications}
					isEditable={isEditable}
				/>
			)}
		</div>
	);
}

function PlanBody({
	hasEnded,
	hasEntries,
	deadline,
	days,
	showContactDetails,
	isEditable,
}: Readonly<{
	hasEnded: boolean;
	hasEntries: boolean;
	deadline: string | undefined;
	days: PlanDay[];
	showContactDetails: boolean;
	isEditable: boolean;
}>) {
	if (hasEnded && !hasEntries) {
		return <EmptyState title="Ingen søknader eller arrangementer ennå" />;
	}

	return (
		<>
			{!hasEntries && (
				<EmptyState title="Ingen søknader eller arrangementer ennå">
					Alle datoene under er ledige.
					{deadline && ` Søknadsfrist ${formatDay(deadline, "long")}.`}
					{isEditable && " Arrangementer som allerede er i kalenderen kan legges til i planen."}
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
								<PlanTable
									days={days}
									showContactDetails={showContactDetails}
									canEdit={isEditable}
								/>
							</div>
							<div className="md:hidden">
								<PlanCards
									days={days}
									showContactDetails={showContactDetails}
									canEdit={isEditable}
								/>
							</div>
						</>
					)}
				</Panel>
			</section>
		</>
	);
}
