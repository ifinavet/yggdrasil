import { osloToday } from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

export const planEventRowValidator = v.object({
	_id: v.id("semesterPlanEvents"),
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

export type PlanEventRow = Infer<typeof planEventRowValidator>;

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
