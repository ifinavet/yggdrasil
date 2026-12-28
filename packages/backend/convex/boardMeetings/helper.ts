import { holidayName } from "@workspace/shared/board-meetings";
import { currentAndNextTerm, osloToday } from "@workspace/shared/time";
import type { QueryCtx } from "../functions";
import { findSemester, listSemesterDates } from "../semesterPlanning/semesters/helper";

const MAX_UPCOMING = 120;

export type Collision = (date: string) => string | undefined;

export async function currentSettings(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingSettings").first();
}

export async function upcomingMeetings(ctx: QueryCtx, today: string) {
	return await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.gte("date", today))
		.take(MAX_UPCOMING);
}

export async function loadCollisions(ctx: QueryCtx, now: number): Promise<Collision> {
	const semesters = await Promise.all(
		currentAndNextTerm(osloToday(now)).map(({ year, term }) => findSemester(ctx, year, term)),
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
	return (date) => holidayName(date) ?? closed.get(date);
}
