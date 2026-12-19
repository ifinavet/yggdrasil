import { HOUR_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { REMINDER_KINDS } from "../events/reminders/schedule";
import { demandCurve, type ForecastTimeline } from "./metrics";

export const UNREGISTRATION_HISTORY_START = Date.UTC(2025, 7, 10);
export const MAX_LOG_ENTRIES = 1000;
export const CURVE_BACKFILL_BATCH = 20;
export const CURVE_BACKFILL_STALE_MS = HOUR_MS;

export type PastCurve = {
	eventId: Id<"events">;
	limit: number;
	curve: number[];
	timeline?: ForecastTimeline;
};

type CurveRow = Omit<Doc<"eventCurves">, "_id" | "_creationTime">;

export function isComparable(event: Doc<"events">) {
	return event.published && !event.externalEvent && event.participationLimit > 0;
}

export function hasComparableHistory(event: Doc<"events">) {
	return isComparable(event) && event.registrationOpens >= UNREGISTRATION_HISTORY_START;
}

export async function forecastTimeline(
	ctx: QueryCtx,
	event: Doc<"events">,
): Promise<ForecastTimeline> {
	const reminders = await Promise.all(
		REMINDER_KINDS.map((kind) =>
			ctx.db
				.query("eventReminders")
				.withIndex("by_eventId_and_kind", (q) => q.eq("eventId", event._id).eq("kind", kind))
				.unique(),
		),
	);
	return {
		registrationOpens: event.registrationOpens,
		eventStart: event.eventStart,
		remindersEnabled: event.remindersEnabled,
		reminderTimes: Object.fromEntries(reminders.flatMap((r) => (r ? [[r.kind, r.queuedAt]] : []))),
	};
}

async function computeCurve(ctx: QueryCtx, event: Doc<"events">): Promise<CurveRow> {
	const log = await ctx.db
		.query("registrationLog")
		.withIndex("by_eventId_and_at", (q) => q.eq("eventId", event._id).lte("at", event.eventStart))
		.take(MAX_LOG_ENTRIES + 1);
	const timeline = await forecastTimeline(ctx, event);
	const usable = log.length > 0 && log.length <= MAX_LOG_ENTRIES;
	return {
		eventId: event._id,
		eventStart: event.eventStart,
		registrationOpens: event.registrationOpens,
		participationLimit: event.participationLimit,
		remindersEnabled: event.remindersEnabled,
		reminderTimes: timeline.reminderTimes ?? {},
		curve: usable ? demandCurve(event, event.participationLimit, log) : null,
	};
}

type CurveInputs = Pick<
	Doc<"events">,
	"eventStart" | "registrationOpens" | "participationLimit" | "remindersEnabled"
>;

function matchesEvent(row: CurveInputs, event: CurveInputs) {
	return (
		row.eventStart === event.eventStart &&
		row.registrationOpens === event.registrationOpens &&
		row.participationLimit === event.participationLimit &&
		row.remindersEnabled === event.remindersEnabled
	);
}

function pastCurveFrom(row: CurveRow): PastCurve | null {
	if (!row.curve) return null;
	return {
		eventId: row.eventId,
		limit: row.participationLimit,
		curve: row.curve,
		timeline: {
			registrationOpens: row.registrationOpens,
			eventStart: row.eventStart,
			remindersEnabled: row.remindersEnabled,
			reminderTimes: row.reminderTimes,
		},
	};
}

async function findCurveRow(ctx: QueryCtx, eventId: Id<"events">) {
	return await ctx.db
		.query("eventCurves")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.unique();
}

export async function loadCurve(ctx: QueryCtx, event: Doc<"events">) {
	const stored = await findCurveRow(ctx, event._id);
	if (stored && matchesEvent(stored, event)) return pastCurveFrom(stored);
	return pastCurveFrom(await computeCurve(ctx, event));
}

// A pace query also reads the company baseline and the selected event's history.
// Bound cold replays independently of the number of stored summaries; the backfill
// supplies the remaining samples without making the first query exceed its budget.
const MAX_COLD_CURVES = 6;

export async function loadCurves(
	ctx: QueryCtx,
	events: readonly Doc<"events">[],
): Promise<PastCurve[]> {
	const rows = await Promise.all(events.map((event) => findCurveRow(ctx, event._id)));
	let cold = 0;
	const curves = await Promise.all(
		events.map(async (event, index) => {
			const stored = rows[index];
			if (stored && matchesEvent(stored, event)) return pastCurveFrom(stored);
			if (cold++ >= MAX_COLD_CURVES) return null;
			return pastCurveFrom(await computeCurve(ctx, event));
		}),
	);
	return curves.filter((curve) => curve !== null);
}

function sameCurve(stored: CurveRow, computed: CurveRow) {
	return (
		matchesEvent(stored, computed) &&
		JSON.stringify(stored.reminderTimes) === JSON.stringify(computed.reminderTimes) &&
		stored.curve?.join() === computed.curve?.join()
	);
}

async function curveRowToKeep(ctx: MutationCtx, event: Doc<"events">, now: number) {
	const stored = await findCurveRow(ctx, event._id);
	if (hasComparableHistory(event) && event.eventStart <= now) return { keep: true, stored };
	if (stored) await ctx.db.delete(stored._id);
	return { keep: false, stored: null };
}

export async function refreshEventCurve(ctx: MutationCtx, event: Doc<"events">, now: number) {
	const { keep, stored } = await curveRowToKeep(ctx, event, now);
	if (!keep) return;
	const computed = await computeCurve(ctx, event);
	if (!stored) await ctx.db.insert("eventCurves", computed);
	else if (!sameCurve(stored, computed)) await ctx.db.replace(stored._id, computed);
}

export async function dropEventCurve(ctx: MutationCtx, eventId: Id<"events">) {
	const stored = await findCurveRow(ctx, eventId);
	if (stored) await ctx.db.delete(stored._id);
}

export async function queueCurveRefresh(ctx: MutationCtx, event: Doc<"events">, now: number) {
	const { keep, stored } = await curveRowToKeep(ctx, event, now);
	if (!keep || (stored && matchesEvent(stored, event))) return;
	await ctx.scheduler.runAfter(0, internal.engagement.curves.refreshCurve, { eventId: event._id });
}

export const refreshCurve = internalMutation({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		const event = await ctx.db.get(eventId);
		if (event) await refreshEventCurve(ctx, event, Date.now());
		else await dropEventCurve(ctx, eventId);
	},
});

export const backfillCurves = internalMutation({
	args: { cursor: v.optional(v.string()), until: v.optional(v.number()) },
	handler: async (ctx, { cursor, until }) => {
		const state = await ctx.db.query("curveBackfill").first();
		const end = until ?? Date.now();
		if (cursor === undefined) {
			const stale = state && !state.done && state._creationTime < end - CURVE_BACKFILL_STALE_MS;
			if (state && !stale) return { finished: state.done };
			if (state) await ctx.db.delete(state._id);
			await ctx.db.insert("curveBackfill", { done: false });
		}
		const page = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) =>
				q.gte("eventStart", UNREGISTRATION_HISTORY_START).lte("eventStart", end),
			)
			.paginate({ numItems: CURVE_BACKFILL_BATCH, cursor: cursor ?? null });
		const now = Date.now();
		await Promise.all(page.page.map((event) => refreshEventCurve(ctx, event, now)));
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.engagement.curves.backfillCurves, {
				cursor: page.continueCursor,
				until: end,
			});
			return { finished: false };
		}
		const running = await ctx.db.query("curveBackfill").first();
		if (running) await ctx.db.patch(running._id, { done: true });
		else await ctx.db.insert("curveBackfill", { done: true });
		return { finished: true };
	},
});
