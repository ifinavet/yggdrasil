import { hasSemesterEnded } from "@workspace/shared/time";
import { v } from "convex/values";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { query } from "../../functions";
import { requireSemesterPlanner } from "../access";
import { listSemesterEvents, requireSemester } from "../semesters/helper";
import {
	getEventDate,
	isEventPlanned,
	listPlanEvents,
	planEventRowValidator,
	toEventRow,
} from "./helper";

export const listForSemester = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(planEventRowValidator),
	handler: async (ctx, { semesterId }) => {
		await requireRole(ctx, internalRoles);

		const semester = await requireSemester(ctx, semesterId);
		const planEventIdByEvent = new Map(
			(await listPlanEvents(ctx, semesterId)).map((row) => [row.eventId, row._id]),
		);
		const events = hasSemesterEnded(semester, Date.now())
			? await listSemesterEvents(ctx, semesterId)
			: await Promise.all([...planEventIdByEvent.keys()].map((eventId) => ctx.db.get(eventId)));
		const rows = await Promise.all(
			events
				.filter((event) => event !== null)
				.map((event) => toEventRow(ctx, event, planEventIdByEvent.get(event._id))),
		);
		return rows.sort((a, b) => a.eventStart - b.eventStart || a.title.localeCompare(b.title, "nb"));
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

		await requireSemester(ctx, semesterId);
		const events = await listSemesterEvents(ctx, semesterId);
		const rows = await Promise.all(
			events.map(async (event) => {
				if (await isEventPlanned(ctx, event._id)) return null;
				const company = await ctx.db.get(event.hostingCompany);
				return {
					_id: event._id,
					date: getEventDate(event),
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
