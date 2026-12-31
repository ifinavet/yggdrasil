import {
	EVENT_CHECKLIST,
	getCompletedSteps,
	getPhaseDueDates,
} from "@workspace/shared/events/checklist";
import { DAY_MS, getOsloDay } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalQuery, type QueryCtx } from "../functions";
import { RECENT_DAYS, searchEvents } from "./eventSearch";

const MAX_EVENTS = 10;
export const MAX_ORGANIZED_EVENTS = 200;
const EARLY_PROMOTION_LABEL = "Avklar promotering med PR-ansvarlig";

async function listOrganizedEvents(ctx: QueryCtx, userId: Id<"users">, earliestStart: number) {
	const roles = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.order("desc")
		.take(MAX_ORGANIZED_EVENTS);
	const eventIds = [...new Set(roles.map(({ eventId }) => eventId))];
	const events = await Promise.all(eventIds.map((id) => ctx.db.get(id)));
	return events
		.filter((event) => event !== null)
		.filter(({ eventStart }) => eventStart >= earliestStart);
}

function sortEvents(events: Doc<"events">[], now: number) {
	const upcomingEvents = events.filter(({ eventStart }) => eventStart >= now);
	const pastEvents = events.filter(({ eventStart }) => eventStart < now);
	return [
		...upcomingEvents.sort((a, b) => a.eventStart - b.eventStart),
		...pastEvents.sort((a, b) => b.eventStart - a.eventStart),
	];
}

function getTasks(event: Doc<"events">, now: number) {
	const isRegistrationOpen = event.published && now >= event.registrationOpens;
	const completedSteps = getCompletedSteps(event);
	const dueDates = getPhaseDueDates(event);
	const steps = EVENT_CHECKLIST.flatMap(({ id: phase, steps }) =>
		steps.map(({ id, label }) => ({
			step: id,
			label: id === "promotion" && !isRegistrationOpen ? EARLY_PROMOTION_LABEL : label,
			dueDate: id === "promotion" && isRegistrationOpen ? undefined : getOsloDay(dueDates[phase]),
			isDone: completedSteps.has(id) || (phase === "planning" && isRegistrationOpen),
		})),
	);
	return {
		eventId: event._id,
		title: event.title,
		eventStart: event.eventStart,
		isPublished: event.published,
		isRegistrationOpen,
		isExternal: event.externalEvent,
		hasFeedbackForm: event.externalEvent ? undefined : event.feedbackEnabled === true,
		doneSteps: steps.filter(({ isDone }) => isDone).map(({ label }) => label),
		remainingSteps: steps
			.filter(({ isDone }) => !isDone)
			.map(({ step, label, dueDate }) => ({ step, label, dueDate })),
	};
}

export async function loadEventTasks(
	ctx: QueryCtx,
	{
		userId,
		now,
		event,
		maxEvents = MAX_EVENTS,
	}: Readonly<{ userId: Id<"users">; now: number; event?: string; maxEvents?: number }>,
) {
	const earliestStart = now - RECENT_DAYS * DAY_MS;
	const events = event
		? await searchEvents(ctx, { event }, earliestStart)
		: await listOrganizedEvents(ctx, userId, earliestStart);
	return {
		total: events.length,
		events: sortEvents(events, now)
			.slice(0, maxEvents)
			.map((match) => getTasks(match, now)),
	};
}

export const list = internalQuery({
	args: { event: v.optional(v.string()) },
	returns: v.object({
		total: v.number(),
		events: v.array(
			v.object({
				eventId: v.id("events"),
				title: v.string(),
				eventStart: v.number(),
				isPublished: v.boolean(),
				isRegistrationOpen: v.boolean(),
				isExternal: v.boolean(),
				hasFeedbackForm: v.optional(v.boolean()),
				doneSteps: v.array(v.string()),
				remainingSteps: v.array(
					v.object({ step: v.string(), label: v.string(), dueDate: v.optional(v.string()) }),
				),
			}),
		),
	}),
	handler: async (ctx, { event }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		return await loadEventTasks(ctx, { userId, now: Date.now(), event });
	},
});
