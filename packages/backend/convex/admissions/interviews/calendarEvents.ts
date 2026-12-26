"use node";

import type { Doc, Id } from "../../_generated/dataModel";
import { calendarEventId, type OwnedAdmissionEvent } from "../../iam/googleCalendar";

type Interview = Doc<"admissionInterviews">;

export async function interviewEventId(interview: Pick<Interview, "_id" | "calendarEventId">) {
	return interview.calendarEventId ?? (await calendarEventId(`navet-admissions:${interview._id}`));
}

export function newOwnerEventId(interview: Pick<Interview, "_id" | "revision">) {
	return calendarEventId(`navet-admissions:${interview._id}:${interview.revision}`);
}

export async function ownedInterviewEvents(
	interviews: readonly Pick<Interview, "_id" | "calendarEventId">[],
	periodId: Id<"admissionPeriods">,
): Promise<Map<string, OwnedAdmissionEvent>> {
	return new Map(
		await Promise.all(
			interviews.map(
				async (interview) =>
					[
						interview._id,
						{ eventId: await interviewEventId(interview), interviewId: interview._id, periodId },
					] as const,
			),
		),
	);
}
