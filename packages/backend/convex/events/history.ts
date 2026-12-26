import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { TRACKED_EVENT_FIELDS } from "./schema";

export async function patchEventTrackingChanges(
	ctx: MutationCtx,
	event: Doc<"events">,
	fields: Partial<Doc<"events">>,
	changedBy?: Id<"users">,
): Promise<void> {
	await ctx.db.patch(event._id, fields);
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
