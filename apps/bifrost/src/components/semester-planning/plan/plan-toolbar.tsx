"use client";

import type { ApplicationStatus } from "@workspace/shared/semester/labels";
import { OptionSelect } from "@workspace/ui/components/option-select";
import type { PlanEventRow, PlanFilter, PlanRow } from "./plan-days";
import { formatPlanStatusLabel } from "./plan-parts";

const FILTER_STATUSES: ApplicationStatus[] = [
	"applied",
	"offer_sent",
	"new_date_requested",
	"confirmed",
];

export function PlanToolbar({
	rows,
	filter,
	onFilterChange,
	hasStatuses,
}: Readonly<{
	rows: readonly Pick<PlanRow | PlanEventRow, "responsibleUserId" | "responsibleName">[];
	filter: PlanFilter;
	onFilterChange: (filter: PlanFilter) => void;
	hasStatuses: boolean;
}>) {
	const responsibleNames = new Map<string, string>();
	for (const row of rows) {
		if (row.responsibleUserId && row.responsibleName) {
			responsibleNames.set(row.responsibleUserId, row.responsibleName);
		}
	}
	const sortedResponsibleNames = [...responsibleNames].sort(([, a], [, b]) =>
		a.localeCompare(b, "nb"),
	);

	return (
		<div className="flex flex-wrap items-center gap-3 sm:me-auto">
			{hasStatuses && (
				<OptionSelect
					value={filter.status}
					onChange={(status) => onFilterChange({ ...filter, status })}
					options={["all" as const, ...FILTER_STATUSES]}
					optionLabel={(status) =>
						status === "all" ? "Alle statuser" : formatPlanStatusLabel(status)
					}
					aria-label="Filtrer på status"
					className="w-fit min-w-[140px]"
				/>
			)}
			<OptionSelect
				value={filter.responsible}
				onChange={(responsible) => onFilterChange({ ...filter, responsible })}
				options={["all", "none", ...sortedResponsibleNames.map(([userId]) => userId)]}
				optionLabel={(id) => {
					if (id === "all") return "Alle kontaktpersoner";
					if (id === "none") return "Uten kontaktperson";
					return sortedResponsibleNames.find(([userId]) => userId === id)?.[1];
				}}
				aria-label="Filtrer på kontaktperson fra Navet"
				className="w-fit min-w-40"
			/>
		</div>
	);
}
