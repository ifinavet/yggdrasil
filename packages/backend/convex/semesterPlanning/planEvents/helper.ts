import { getOsloDay } from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { loadCompanyWithLogo } from "../../events/queries";
import type { MutationCtx, QueryCtx } from "../../functions";
import { buildTeamFields, loadEventTeam } from "../applications/helper";

export const planEventRowValidator = v.object({
	planEventId: v.optional(v.id("semesterPlanEvents")),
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

type PlanEventRow = Infer<typeof planEventRowValidator>;

export async function toEventRow(
	ctx: QueryCtx,
	event: Doc<"events">,
	planEventId?: Id<"semesterPlanEvents">,
): Promise<PlanEventRow> {
	const [company, team] = await Promise.all([
		loadCompanyWithLogo(ctx, event.hostingCompany),
		loadEventTeam(ctx, event._id),
	]);
	return {
		...(planEventId ? { planEventId } : {}),
		eventId: event._id,
		date: getEventDate(event),
		eventStart: event.eventStart,
		title: event.title,
		companyName: company.name,
		...(company.logoUrl ? { logoUrl: company.logoUrl } : {}),
		published: event.published,
		participationLimit: event.participationLimit,
		...buildTeamFields(team),
	};
}

export function getEventDate(event: Pick<Doc<"events">, "eventStart">): string {
	return getOsloDay(event.eventStart);
}

export function listPlanEvents(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"semesterPlanEvents">[]> {
	return ctx.db
		.query("semesterPlanEvents")
		.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
		.collect();
}

export function findPlanEvent(
	ctx: QueryCtx | MutationCtx,
	eventId: Id<"events">,
): Promise<Doc<"semesterPlanEvents"> | null> {
	return ctx.db
		.query("semesterPlanEvents")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
}

export function findApplicationForEvent(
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
