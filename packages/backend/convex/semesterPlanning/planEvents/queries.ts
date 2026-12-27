import { hasSemesterEnded, SEMESTER_BY_TERM } from "@workspace/shared/time";
import { v } from "convex/values";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { eventsInSemester } from "../../events/helper";
import { query } from "../../functions";
import { requireSemesterPlanner } from "../access";
import { semesterTerm } from "../schema";
import { eventsInSemesterRange, requireSemester } from "../semesters/helper";
import {
	eventDate,
	isEventPlanned,
	listPlanEvents,
	pastEventRowValidator,
	planEventRowValidator,
	toEventRow,
} from "./helper";

export const listForSemester = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(planEventRowValidator),
	handler: async (ctx, { semesterId }) => {
		await requireRole(ctx, internalRoles);

		const rows = await Promise.all(
			(await listPlanEvents(ctx, semesterId)).map(async (planEvent) => {
				const event = await ctx.db.get(planEvent.eventId);
				if (!event) return null;
				return { _id: planEvent._id, ...(await toEventRow(ctx, event)) };
			}),
		);
		return rows
			.filter((row) => row !== null)
			.sort((a, b) => a.eventStart - b.eventStart || a.title.localeCompare(b.title, "nb"));
	},
});

export const listPast = query({
	args: { year: v.number(), term: semesterTerm },
	returns: v.array(pastEventRowValidator),
	handler: async (ctx, { year, term }) => {
		await requireRole(ctx, internalRoles);

		if (!hasSemesterEnded({ year, term }, Date.now())) return [];
		const events = await eventsInSemester(ctx, SEMESTER_BY_TERM[term], year);
		return Promise.all(events.map((event) => toEventRow(ctx, event)));
	},
});

export const candidates = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(
		v.object({
			_id: v.id("events"),
			date: v.string(),
			eventStart: v.number(),
			title: v.string(),
			companyName: v.string(),
			published: v.boolean(),
		}),
	),
	handler: async (ctx, { semesterId }) => {
		await requireSemesterPlanner(ctx);

		const semester = await requireSemester(ctx, semesterId);
		const events = await eventsInSemesterRange(ctx, semester);
		const rows = await Promise.all(
			events.map(async (event) => {
				if (await isEventPlanned(ctx, event._id)) return null;
				const company = await ctx.db.get(event.hostingCompany);
				return {
					_id: event._id,
					date: eventDate(event),
					eventStart: event.eventStart,
					title: event.title,
					companyName: company?.name ?? "Ukjent",
					published: event.published,
				};
			}),
		);
		return rows.filter((row) => row !== null);
	},
});
