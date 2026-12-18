import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalQuery, type MutationCtx } from "../_generated/server";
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

export const participationLimitAt = internalQuery({
	args: { eventId: v.id("events"), at: v.number() },
	handler: async (ctx, { eventId, at }): Promise<number | null> => {
		const nextChange = await ctx.db
			.query("eventFieldChanges")
			.withIndex("by_eventId_and_field_and_changedAt", (q) =>
				q.eq("eventId", eventId).eq("field", "participationLimit").gt("changedAt", at),
			)
			.first();
		if (nextChange) return nextChange.before;
		const event = await ctx.db.get(eventId);
		return event ? event.participationLimit : null;
	},
});
