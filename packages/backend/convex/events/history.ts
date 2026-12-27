import { isSameSemester, osloToday, termOfDay } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { findPlanEvent } from "../semesterPlanning/planEvents/helper";
import { semesterForEvent } from "../semesterPlanning/semesters/helper";
import { TRACKED_EVENT_FIELDS } from "./schema";

async function moveToSemester(ctx: MutationCtx, event: Doc<"events">, eventStart: number) {
	const [before, after] = [event.eventStart, eventStart].map((at) => termOfDay(osloToday(at)));
	if (!before || !after || isSameSemester(before, after)) return;
	const semesterId = await semesterForEvent(ctx, eventStart);
	const planEvent = await findPlanEvent(ctx, event._id);
	await ctx.db.patch(event._id, { semesterId });
	if (planEvent) await ctx.db.patch(planEvent._id, { semesterId });
}

export async function patchEventTrackingChanges(
	ctx: MutationCtx,
	event: Doc<"events">,
	fields: Partial<Doc<"events">>,
	changedBy?: Id<"users">,
): Promise<void> {
	await ctx.db.patch(event._id, fields);
	if (fields.eventStart !== undefined) await moveToSemester(ctx, event, fields.eventStart);
	const changedAt = Date.now();
	const changes = TRACKED_EVENT_FIELDS.flatMap((field) => {
		const after = fields[field];
		return after === undefined || after === event[field] ? [] : [{ field, after }];
	});
	await Promise.all(
		changes.map(({ field, after }) =>
			ctx.db.insert("eventFieldChanges", {
				eventId: event._id,
				field,
				before: event[field],
				after,
				changedAt,
				changedBy,
			}),
		),
	);
}
