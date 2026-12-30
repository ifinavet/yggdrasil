"use node";

import type { Doc, Id } from "../../_generated/dataModel";
import { buildCalendarEventId, type OwnedAdmissionEvent } from "../../iam/googleCalendar";

type Interview = Doc<"admissionInterviews">;

export async function getInterviewEventId(interview: Pick<Interview, "_id" | "calendarEventId">) {
	return (
		interview.calendarEventId ?? (await buildCalendarEventId(`navet-admissions:${interview._id}`))
	);
}

export function buildNewOwnerEventId(interview: Pick<Interview, "_id" | "revision">) {
	return buildCalendarEventId(`navet-admissions:${interview._id}:${interview.revision}`);
}

export async function buildOwnedEventMap(
	interviews: readonly Pick<Interview, "_id" | "calendarEventId">[],
	periodId: Id<"admissionPeriods">,
): Promise<Map<string, OwnedAdmissionEvent>> {
	return new Map(
		await Promise.all(
			interviews.map(
				async (interview) =>
					[
						interview._id,
						{ eventId: await getInterviewEventId(interview), interviewId: interview._id, periodId },
					] as const,
			),
		),
	);
}
