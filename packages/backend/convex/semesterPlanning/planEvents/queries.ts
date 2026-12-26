import { v } from "convex/values";
import { query } from "../../_generated/server";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { companyWithLogo } from "../../events/queries";
import { requireSemesterPlanner } from "../access";
import { fullName, loadEventTeam } from "../applications/helper";
import { eventsInSemesterRange, requireSemester } from "../semesters/helper";
import { eventDate, isEventPlanned, listPlanEvents, planEventRowValidator } from "./helper";

export const listForSemester = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(planEventRowValidator),
	handler: async (ctx, { semesterId }) => {
		await requireRole(ctx, internalRoles);

		const rows = await Promise.all(
			(await listPlanEvents(ctx, semesterId)).map(async (planEvent) => {
				const event = await ctx.db.get(planEvent.eventId);
				if (!event) return null;
				const [company, { responsible, org, helpers }] = await Promise.all([
					companyWithLogo(ctx, event.hostingCompany),
					loadEventTeam(ctx, event._id),
				]);
				return {
					_id: planEvent._id,
					eventId: event._id,
					date: eventDate(event),
					eventStart: event.eventStart,
					title: event.title,
					companyName: company.name,
					...(company.logoUrl ? { logoUrl: company.logoUrl } : {}),
					published: event.published,
					participationLimit: event.participationLimit,
					...(responsible
						? { responsibleUserId: responsible._id, responsibleName: fullName(responsible) }
						: {}),
					...(org ? { orgResponsibleName: fullName(org) } : {}),
					helpers: helpers.map((helper) => ({ userId: helper._id, name: fullName(helper) })),
				};
			}),
		);
		return rows
			.filter((row) => row !== null)
			.sort((a, b) => a.eventStart - b.eventStart || a.title.localeCompare(b.title, "nb"));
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
