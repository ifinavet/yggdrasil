import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import type { Id } from "../../_generated/dataModel";
import { withDeleted } from "../../deletions/database";
import type { MutationCtx } from "../../functions";
import { countRegistrationsWithStatus } from "../helper";

export async function findRegistration(
	ctx: MutationCtx,
	eventId: Id<"events">,
	userId: Id<"users">,
) {
	return await ctx.db
		.query("registrations")
		.withIndex("by_eventId_and_userId", (q) => q.eq("eventId", eventId).eq("userId", userId))
		.first();
}

export async function countHeldSeats(
	ctx: MutationCtx,
	eventId: Id<"events">,
	excludedUserId?: Id<"users">,
): Promise<number> {
	const undoable = await withDeleted(ctx)
		.query("registrations")
		.withIndex("by_eventId_and_deletedAt", (q) =>
			q.eq("eventId", eventId).gt("deletedAt", Date.now() - UNDO_WINDOW_MS),
		)
		.collect();
	const userIds = new Set(
		undoable
			.filter(({ status, userId }) => status !== "waitlist" && userId !== excludedUserId)
			.map(({ userId }) => userId),
	);
	const returned = await Promise.all(
		[...userIds].map((userId) => findRegistration(ctx, eventId, userId)),
	);
	return returned.filter((registration) => registration === null).length;
}

export async function countTakenSeats(
	ctx: MutationCtx,
	eventId: Id<"events">,
	excludedUserId?: Id<"users">,
): Promise<number> {
	const counts = await Promise.all([
		countRegistrationsWithStatus(ctx, eventId, "registered"),
		countRegistrationsWithStatus(ctx, eventId, "pending"),
		countHeldSeats(ctx, eventId, excludedUserId),
	]);
	return counts.reduce((sum, count) => sum + count, 0);
}
