import { getOsloDay } from "@workspace/shared/time";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { formatFullName } from "../users/names";
import { findUpcomingMeetings } from "./helper";
import { calculateStartTime, type Meeting } from "./rules";

export async function findNextMeeting(ctx: QueryCtx, now: number) {
	const meetings = await findUpcomingMeetings(ctx, getOsloDay(now));
	return meetings.find((meeting) => !meeting.cancelled && calculateStartTime(meeting) > now);
}

export async function listInternalNames(ctx: QueryCtx) {
	const internals = await ctx.db.query("internals").collect();
	const users = await Promise.all(internals.map(({ userId }) => ctx.db.get(userId)));
	return users.flatMap((user) => (user ? [{ userId: user._id, name: formatFullName(user) }] : []));
}

export async function countStraffepils(ctx: QueryCtx, meeting: Meeting) {
	const counts = new Map<Id<"users">, number>();
	if (meeting.cancelled) return counts;
	const previousMeeting = await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.lt("date", meeting.date))
		.order("desc")
		.filter((q) => q.neq(q.field("cancelled"), true))
		.first();
	const previousStart = previousMeeting ? calculateStartTime(previousMeeting) : 0;
	const straffepils = ctx.db
		.query("straffepils")
		.withIndex("by_creation_time", (q) =>
			q.gte("_creationTime", previousStart).lt("_creationTime", calculateStartTime(meeting)),
		);
	for await (const { userId } of straffepils) counts.set(userId, (counts.get(userId) ?? 0) + 1);
	return counts;
}

export async function removeStraffepils(ctx: MutationCtx, userId: Id<"users">) {
	const straffepils = await ctx.db
		.query("straffepils")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	await Promise.all(straffepils.map(({ _id }) => ctx.db.delete(_id)));
}
