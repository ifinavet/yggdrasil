import type { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import {
	type ApplicationStatus,
	formatClosedLabel,
	isActiveStatus,
} from "@workspace/shared/semester/labels";
import type { FunctionReturnType } from "convex/server";

export type PlanRow = FunctionReturnType<
	typeof api.semesterPlanning.applications.queries.getPlan
>[number];

export type PlanEventRow = FunctionReturnType<
	typeof api.semesterPlanning.planEvents.queries.listForSemester
>[number];

export type EditorDetails = Pick<Doc<"companyApplications">, "orgNumber" | "contact">;

export type PlanDay =
	| { kind: "closed"; date: string; label: string }
	| { kind: "free"; date: string }
	| { kind: "assigned"; date: string; row: PlanRow; details?: EditorDetails }
	| { kind: "event"; date: string; event: PlanEventRow; isExtraDay: boolean };

function indexRows(rows: readonly PlanRow[]) {
	const rowsByDate = new Map<string, PlanRow>();
	const applicationEvents = new Set<Id<"events">>();
	for (const row of rows) {
		if (!isActiveStatus(row.status)) continue;
		if (row.assignedDate) rowsByDate.set(row.assignedDate, row);
		if (row.eventId) applicationEvents.add(row.eventId);
	}
	return { byDate: rowsByDate, applicationEvents };
}

function groupEventsByDate(events: readonly PlanEventRow[], skip: ReadonlySet<Id<"events">>) {
	const eventsByDate = new Map<string, PlanEventRow[]>();
	for (const event of events) {
		if (skip.has(event.eventId)) continue;
		eventsByDate.set(event.date, [...(eventsByDate.get(event.date) ?? []), event]);
	}
	return eventsByDate;
}

function buildSemesterDateDay(
	semesterDate: Doc<"semesterDates">,
	row: PlanRow | undefined,
	details: EditorDetails | undefined,
	hasEvents: boolean,
): PlanDay | null {
	const { date, closedLabel } = semesterDate;
	if (closedLabel !== undefined) {
		return { kind: "closed", date, label: formatClosedLabel(closedLabel) };
	}
	if (row) return { kind: "assigned", date, row, details };
	return hasEvents ? null : { kind: "free", date };
}

export function buildPlanDays(
	dates: readonly Doc<"semesterDates">[],
	rows: readonly PlanRow[],
	editorApplications: readonly Doc<"companyApplications">[] | undefined,
	events: readonly PlanEventRow[] = [],
): PlanDay[] {
	const { byDate, applicationEvents } = indexRows(rows);
	const details = new Map<Id<"companyApplications">, EditorDetails>(
		(editorApplications ?? []).map((application) => [application._id, application]),
	);
	const eventsByDate = groupEventsByDate(events, applicationEvents);
	const semesterDates = new Map(dates.map((date) => [date.date, date]));
	const allDates = [...new Set([...semesterDates.keys(), ...eventsByDate.keys()])].sort((a, b) =>
		a.localeCompare(b),
	);

	return allDates.flatMap((date) => {
		const semesterDate = semesterDates.get(date);
		const dayEvents = eventsByDate.get(date) ?? [];
		const row = byDate.get(date);
		const day =
			semesterDate &&
			buildSemesterDateDay(semesterDate, row, row && details.get(row._id), dayEvents.length > 0);
		return [
			...(day ? [day] : []),
			...dayEvents.map(
				(event): PlanDay => ({
					kind: "event",
					date,
					event,
					isExtraDay: dates.length > 0 && !semesterDate,
				}),
			),
		];
	});
}

export type PlanFilter = {
	status: ApplicationStatus | "all";
	responsible: string;
};

export const NO_FILTER: PlanFilter = { status: "all", responsible: "all" };

function matchesResponsible(responsibleUserId: string | undefined, filter: PlanFilter): boolean {
	if (filter.responsible === "none") return responsibleUserId === undefined;
	return filter.responsible === "all" || responsibleUserId === filter.responsible;
}

export function filterPlanDays(days: readonly PlanDay[], filter: PlanFilter): PlanDay[] {
	if (filter.status === "all" && filter.responsible === "all") return [...days];
	return days.filter((day) => {
		if (day.kind === "event") {
			return filter.status === "all" && matchesResponsible(day.event.responsibleUserId, filter);
		}
		if (day.kind !== "assigned") return false;
		if (filter.status !== "all" && day.row.status !== filter.status) return false;
		return matchesResponsible(day.row.responsibleUserId, filter);
	});
}
