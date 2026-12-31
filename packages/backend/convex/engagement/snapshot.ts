import { DAY_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import {
	forecastTimeline,
	hasComparableHistory,
	isComparable,
	loadCurves,
	MAX_LOG_ENTRIES,
	type PastCurve,
	UNREGISTRATION_HISTORY_START,
} from "./curves";
import {
	alignCurve,
	BASELINE_SIZE,
	COMPANY_BASELINE,
	calculateMedianCurve,
	calculateSeatDelta,
	classifyEngagement,
	computeProgress,
	type ForecastTimeline,
	filterRecentUnregistrations,
	projectFill,
} from "./metrics";
import { loadEventStats } from "./stats";

export const MAX_REGISTRATIONS_PER_EVENT = 1000;
const PAST_EVENTS_FOR_BASELINE = 60;
export const MIN_FORECAST_EVENTS = 3;
// Each history reads up to 4,001 registrations and 4,001 log entries.
// Three events leave room below the 32,000-document transaction ceiling.
export const STATS_SWEEP_BATCH = 3;
export const STATS_REPAIR_BATCH = STATS_SWEEP_BATCH;
export { DAY_MS as STATS_REPAIR_PAST_MS } from "@workspace/shared/time";
export const STATS_REPAIR_HORIZON_MS = 14 * DAY_MS;

export async function listNewLogEntries(ctx: QueryCtx, eventId: Id<"events">, since: number) {
	return await ctx.db
		.query("registrationLog")
		.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId).gt("at", since))
		.take(MAX_LOG_ENTRIES);
}

export async function loadPastCurves(ctx: QueryCtx, until: number) {
	const pastEvents = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q.gte("eventStart", UNREGISTRATION_HISTORY_START).lt("eventStart", until),
		)
		.order("desc")
		.take(PAST_EVENTS_FOR_BASELINE);
	return await loadCurves(ctx, pastEvents.filter(hasComparableHistory));
}

export async function loadCompanyCurves(ctx: QueryCtx, companyId: Id<"companies">, until: number) {
	const comparableEvents: Doc<"events">[] = [];
	for (const event of await ctx.db
		.query("events")
		.withIndex("by_hostingCompany_and_eventStart", (q) =>
			q
				.eq("hostingCompany", companyId)
				.gte("eventStart", UNREGISTRATION_HISTORY_START)
				.lt("eventStart", until),
		)
		.order("desc")
		.take(PAST_EVENTS_FOR_BASELINE)) {
		if (hasComparableHistory(event)) comparableEvents.push(event);
		if (comparableEvents.length === COMPANY_BASELINE.size) break;
	}
	return await loadCurves(ctx, comparableEvents);
}

export function createBaseline(
	pastCurves: readonly PastCurve[],
	limit: number,
	companyCurves: readonly PastCurve[] = [],
	timeline?: ForecastTimeline,
) {
	const hasMatchingReminders = (pastEvent: PastCurve) =>
		pastEvent.timeline?.remindersEnabled === undefined ||
		timeline?.remindersEnabled === undefined ||
		pastEvent.timeline.remindersEnabled === timeline.remindersEnabled;
	const scaleAlignedCurve = (pastEvent: PastCurve) => {
		const curve =
			timeline && pastEvent.timeline
				? alignCurve(pastEvent.curve, pastEvent.timeline, timeline)
				: pastEvent.curve;
		return curve.map((fill) => Math.min(1, fill * (pastEvent.limit / limit)));
	};
	const matchingCompanyCurves = companyCurves
		.filter(hasMatchingReminders)
		.slice(0, COMPANY_BASELINE.size);
	const companyEventIds = new Set(matchingCompanyCurves.map((pastEvent) => pastEvent.eventId));
	const pool = pastCurves
		.filter(
			(pastEvent) => hasMatchingReminders(pastEvent) && !companyEventIds.has(pastEvent.eventId),
		)
		.slice(0, BASELINE_SIZE);
	const poolCurve = calculateMedianCurve(pool.map(scaleAlignedCurve));
	const companyCurve = calculateMedianCurve(matchingCompanyCurves.map(scaleAlignedCurve));
	const size = pool.length + matchingCompanyCurves.length;
	if (companyCurve && matchingCompanyCurves.length >= MIN_FORECAST_EVENTS)
		return { curve: companyCurve, size: matchingCompanyCurves.length };
	if (!companyCurve) return poolCurve && { curve: poolCurve, size };
	if (!poolCurve) return { curve: companyCurve, size };
	const weight =
		matchingCompanyCurves.length / (matchingCompanyCurves.length + COMPANY_BASELINE.poolWeight);
	const curve = companyCurve.map(
		(value, step) => weight * value + (1 - weight) * (poolCurve[step] as number),
	);
	return { curve, size };
}

export async function loadLiveState(ctx: QueryCtx, event: Doc<"events">, now: number) {
	const stats = await loadEventStats(ctx, event, Number.POSITIVE_INFINITY);
	const recentLog = await listNewLogEntries(ctx, event._id, now - DAY_MS);
	const unregistrations = filterRecentUnregistrations(recentLog, now);
	return {
		registered: stats.registered,
		waitlist: stats.waitlist,
		unregistrations,
		delta24h: calculateSeatDelta(recentLog),
		status: classifyEngagement({
			now,
			timeline: event,
			limit: event.participationLimit,
			registered: stats.registered,
			filledAt: stats.filledAt,
			unregistrations: unregistrations.length,
		}),
	};
}

export async function buildSnapshot(
	ctx: QueryCtx,
	event: Doc<"events">,
	now: number,
	pastCurves: readonly PastCurve[],
) {
	const live = await loadLiveState(ctx, event, now);
	const companyCurves = await loadCompanyCurves(
		ctx,
		event.hostingCompany,
		Math.min(now, event.eventStart),
	);
	const baseline = createBaseline(
		pastCurves,
		event.participationLimit,
		companyCurves,
		await forecastTimeline(ctx, event),
	);
	const progress = computeProgress(event, now);
	const demandFill = (live.registered + live.waitlist) / event.participationLimit;

	return {
		...live,
		demandFill,
		progress,
		baseline,
		projectedFill: projectFill(demandFill, progress, baseline?.curve ?? null),
	};
}

export async function listUpcomingEvents(ctx: QueryCtx, now: number, limit: number) {
	const upcomingEvents: Doc<"events">[] = [];
	for await (const event of ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", now))) {
		if (isComparable(event)) upcomingEvents.push(event);
		if (upcomingEvents.length === limit) break;
	}
	return upcomingEvents;
}
