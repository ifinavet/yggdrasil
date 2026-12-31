import { getHolidayName } from "@workspace/shared/board-meetings";
import { getOsloDay, getTermPair } from "@workspace/shared/time";
import type { QueryCtx } from "../functions";
import { findSemester, listSemesterDates } from "../semesterPlanning/semesters/helper";
import type { Meeting } from "./rules";
import { assignSecretaries, listBoardMembers } from "./secretaries";

const MAX_UPCOMING = 120;
const MAX_PAST = 500;

export type CollisionLookup = (date: string) => string | undefined;

export async function findSettings(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingSettings").first();
}

export async function findUpcomingMeetings(ctx: QueryCtx, today: string) {
	return await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.gte("date", today))
		.take(MAX_UPCOMING);
}

export async function loadCollisions(ctx: QueryCtx, now: number): Promise<CollisionLookup> {
	const semesters = await Promise.all(
		getTermPair(getOsloDay(now)).map(({ year, term }) => findSemester(ctx, year, term)),
	);
	const dates = await Promise.all(
		semesters.map((semester) => (semester ? listSemesterDates(ctx, semester._id) : [])),
	);
	const closed = new Map(
		dates
			.flat()
			.filter(({ closedLabel }) => closedLabel !== undefined)
			.map(({ date, closedLabel }) => [
				date,
				closedLabel?.trim() || "en stengt dag i semesterplanen",
			]),
	);
	return (date) => getHolidayName(date) ?? closed.get(date);
}

export async function loadSeries(ctx: QueryCtx, now: number) {
	const today = getOsloDay(now);
	const [settings, upcoming, past, findCollision] = await Promise.all([
		findSettings(ctx),
		findUpcomingMeetings(ctx, today),
		ctx.db
			.query("boardMeetings")
			.withIndex("by_date", (q) => q.lt("date", today))
			.order("desc")
			.take(MAX_PAST),
		loadCollisions(ctx, now),
	]);
	const board = await listBoardMembers(ctx, settings?.secretaryOverrides);
	const assigned = assignSecretaries(
		[...[...past].reverse(), ...upcoming],
		board,
		({ date }) => date < today || findCollision(date) !== undefined,
	);
	const findSecretary = ({ _id, secretary }: Meeting) => assigned.get(_id) ?? secretary;
	return { today, settings, upcoming, past, findCollision, board, findSecretary };
}

export type Series = Awaited<ReturnType<typeof loadSeries>>;
