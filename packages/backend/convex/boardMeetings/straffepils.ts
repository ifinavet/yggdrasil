import { osloToday } from "@workspace/shared/time";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { fullName } from "../users/names";
import { type Series, upcomingMeetings } from "./helper";
import { type Meeting, startEpoch } from "./rules";

const MAX_STRAFFEPILS = 200;

export async function findNextMeeting(ctx: QueryCtx, now: number) {
	const meetings = await upcomingMeetings(ctx, osloToday(now));
	return meetings.find((meeting) => !meeting.cancelled && startEpoch(meeting) > now);
}

export async function listInternalNames(ctx: QueryCtx) {
	const internals = await ctx.db.query("internals").collect();
	const users = await Promise.all(internals.map(({ userId }) => ctx.db.get(userId)));
	return users.flatMap((user) => (user ? [{ userId: user._id, name: fullName(user) }] : []));
}

export async function countStraffepils(
	ctx: QueryCtx,
	{ past, upcoming }: Pick<Series, "past" | "upcoming">,
	meeting: Meeting,
) {
	const counts = new Map<Id<"users">, number>();
	if (meeting.cancelled) return counts;
	const start = startEpoch(meeting);
	const previousStarts = [...past, ...upcoming]
		.filter(({ cancelled }) => !cancelled)
		.map(startEpoch)
		.filter((previousStart) => previousStart < start);
	const straffepils = await ctx.db
		.query("straffepils")
		.withIndex("by_creation_time", (q) =>
			q.gte("_creationTime", Math.max(0, ...previousStarts)).lt("_creationTime", start),
		)
		.take(MAX_STRAFFEPILS);
	for (const { userId } of straffepils) counts.set(userId, (counts.get(userId) ?? 0) + 1);
	return counts;
}

export async function removeStraffepils(ctx: MutationCtx, userId: Id<"users">) {
	const straffepils = await ctx.db
		.query("straffepils")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	await Promise.all(straffepils.map(({ _id }) => ctx.db.delete(_id)));
}
