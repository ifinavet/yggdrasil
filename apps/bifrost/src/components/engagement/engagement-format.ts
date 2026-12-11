import type { api } from "@workspace/backend/convex/api";
import {
	DATE_PATTERNS,
	EVENT_SEMESTER_LABELS,
	type EventSemester,
	eventSemesterRange,
	formatOsloDate,
} from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";

export type UpcomingData = FunctionReturnType<typeof api.engagement.queries.upcoming>;
export type UpcomingEvent = UpcomingData["events"][number];
export type EngagementAlert = UpcomingData["alerts"][number];
export type UnregisterLog = FunctionReturnType<typeof api.engagement.queries.unregisterLog>;

export function opensLabel(opensAt: number) {
	return `Åpner ${formatOsloDate(opensAt, DATE_PATTERNS.shortDate)}`;
}

export function followUpNote({ entries, topDestination, followUpMinutes }: UnregisterLog) {
	if (!topDestination) return null;
	return `${topDestination.count} av ${entries.length} meldte seg på ${topDestination.title} innen ${followUpMinutes} minutter etter avmeldingen.`;
}

export type SemesterOption = { semester: EventSemester; year: number };

export function semesterValue({ semester, year }: SemesterOption) {
	return `${year}-${semester}`;
}

export function semesterLabel({ semester, year }: SemesterOption) {
	return `${EVENT_SEMESTER_LABELS[semester]} ${year}`;
}

export function startedSemesters(semesters: readonly SemesterOption[], now: number) {
	return semesters
		.filter(({ semester, year }) => eventSemesterRange(semester, year).start <= now)
		.reverse();
}
