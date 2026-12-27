import { osloToday } from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { companyWithLogo } from "../../events/queries";
import type { MutationCtx, QueryCtx } from "../../functions";
import { fullName, loadEventTeam } from "../applications/helper";

const eventRow = v.object({
	eventId: v.id("events"),
	date: v.string(),
	eventStart: v.number(),
	title: v.string(),
	companyName: v.string(),
	logoUrl: v.optional(v.string()),
	published: v.boolean(),
	participationLimit: v.number(),
	responsibleUserId: v.optional(v.id("users")),
	responsibleName: v.optional(v.string()),
	orgResponsibleName: v.optional(v.string()),
	helpers: v.array(v.object({ userId: v.id("users"), name: v.string() })),
});

export const planEventRowValidator = eventRow.extend({ _id: v.id("semesterPlanEvents") });
export const pastEventRowValidator = eventRow;

type EventRow = Infer<typeof eventRow>;

export async function toEventRow(ctx: QueryCtx, event: Doc<"events">): Promise<EventRow> {
	const [company, { responsible, org, helpers }] = await Promise.all([
		companyWithLogo(ctx, event.hostingCompany),
		loadEventTeam(ctx, event._id),
	]);
	return {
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
}

export function eventDate(event: Pick<Doc<"events">, "eventStart">): string {
	return osloToday(event.eventStart);
}

export async function listPlanEvents(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"semesterPlanEvents">[]> {
	return ctx.db
		.query("semesterPlanEvents")
		.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
		.collect();
}

export async function findPlanEvent(
	ctx: QueryCtx | MutationCtx,
	eventId: Id<"events">,
): Promise<Doc<"semesterPlanEvents"> | null> {
	return ctx.db
		.query("semesterPlanEvents")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
}

export async function findApplicationForEvent(
	ctx: QueryCtx | MutationCtx,
	eventId: Id<"events">,
): Promise<Doc<"companyApplications"> | null> {
	return ctx.db
		.query("companyApplications")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
}

export async function isEventPlanned(
	ctx: QueryCtx | MutationCtx,
	eventId: Id<"events">,
): Promise<boolean> {
	return (
		(await findPlanEvent(ctx, eventId)) !== null ||
		(await findApplicationForEvent(ctx, eventId)) !== null
	);
}
