import { DAY_MS } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { isArchivedEvent } from "../events/archive/helper";
import { hasShownUp } from "../events/registrations/helpers";
import type { MutationCtx, QueryCtx } from "../functions";
import { queueCurveRefresh } from "./curves";
import { findFillTime, loadRegistrationHistory, replayRegistrations } from "./history";
import { computeSeatFacts } from "./seatFacts";

export type EventNumbers = Omit<Doc<"eventStats">, "_id" | "_creationTime">;

function buildArchivedStats(event: Doc<"events">): EventNumbers {
	const { registered = 0, attended } = event.importedTurnout ?? {};
	return {
		eventId: event._id,
		eventStart: event.eventStart,
		participationLimit: event.participationLimit,
		changedAt: 0,
		registered,
		waitlist: 0,
		pending: 0,
		attendanceRecorded: attended !== undefined,
		showedUp: attended ?? 0,
		noShows: attended === undefined ? 0 : Math.max(0, registered - attended),
		filledAt: null,
		lateUnregistrations: 0,
		registrants: [],
	};
}

export async function computeEventStats(
	ctx: QueryCtx,
	event: Doc<"events">,
	cutoff = Number.POSITIVE_INFINITY,
	preloaded?: Awaited<ReturnType<typeof loadRegistrationHistory>>,
): Promise<EventNumbers> {
	if (isArchivedEvent(event)) return buildArchivedStats(event);
	const history = preloaded ?? (await loadRegistrationHistory(ctx, event._id));
	const entries = history.entries.filter(({ at }) => at <= cutoff);
	const rows =
		cutoff === Number.POSITIVE_INFINITY
			? history.registrations
			: replayRegistrations(history, cutoff);
	const registered = rows.filter((row) => row.status === "registered");
	const recorded = registered.some((row) => row.attendanceStatus);
	const windowStart = event.eventStart - DAY_MS;
	return {
		eventId: event._id,
		eventStart: event.eventStart,
		participationLimit: event.participationLimit,
		changedAt: entries.at(-1)?.at ?? 0,
		registered: registered.length,
		waitlist: rows.filter((row) => row.status === "waitlist").length,
		pending: rows.filter((row) => row.status === "pending").length,
		attendanceRecorded: recorded,
		showedUp: registered.filter(({ attendanceStatus }) => hasShownUp(attendanceStatus)).length,
		noShows: registered.filter(({ attendanceStatus }) => attendanceStatus === "no_show").length,
		filledAt: findFillTime(entries, event.participationLimit),
		lateUnregistrations: entries.filter(
			(entry) =>
				entry.change === "unregistered" &&
				entry.fromStatus === "registered" &&
				entry.at > windowStart &&
				entry.at <= event.eventStart,
		).length,
		registrants: registered.map((row) => row.userId),
	};
}

export function isCurrentStats(
	stats: Doc<"eventStats">,
	event: Doc<"events">,
	now: number,
): boolean {
	return (
		stats.eventStart === event.eventStart &&
		stats.participationLimit === event.participationLimit &&
		stats.changedAt <= now
	);
}

export function isFullyRecorded(stats: EventNumbers): boolean {
	return stats.registered > 0 && stats.showedUp + stats.noShows === stats.registered;
}

export async function findStatsRow(ctx: QueryCtx, eventId: Id<"events">) {
	return await ctx.db
		.query("eventStats")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
}

export async function loadStatsRows(ctx: QueryCtx, from: number, to: number) {
	const rows = await ctx.db
		.query("eventStats")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", from).lt("eventStart", to))
		.collect();
	return new Map(rows.map((row) => [row.eventId, row]));
}

export async function loadEventNumbers(
	ctx: QueryCtx,
	event: Doc<"events">,
	now: number,
	preloaded?: Doc<"eventStats"> | null,
): Promise<EventNumbers> {
	const stored = preloaded === undefined ? await findStatsRow(ctx, event._id) : preloaded;
	if (stored && isCurrentStats(stored, event, now)) return stored;
	return await computeEventStats(ctx, event, now);
}

export type RefreshOutcome = "created" | "patched" | "unchanged" | "removed" | "skipped";

function hasSameNumbers(stored: Doc<"eventStats">, computed: EventNumbers) {
	const keys = new Set([...Object.keys(computed), ...Object.keys(stored)]);
	keys.delete("_id");
	keys.delete("_creationTime");
	return [...keys].every(
		(key) =>
			JSON.stringify(computed[key as keyof EventNumbers]) ===
			JSON.stringify(stored[key as keyof EventNumbers]),
	);
}

export async function refreshEventStats(
	ctx: MutationCtx,
	eventId: Id<"events">,
): Promise<RefreshOutcome> {
	const stored = await findStatsRow(ctx, eventId);
	const event = await ctx.db.get(eventId);
	if (!event) {
		if (!stored) return "unchanged";
		await ctx.db.delete(stored._id);
		return "removed";
	}
	let computed: EventNumbers;
	try {
		const history = await loadRegistrationHistory(ctx, event._id);
		computed = {
			...(await computeEventStats(ctx, event, Number.POSITIVE_INFINITY, history)),
			...(event.eventStart <= Date.now() && !isArchivedEvent(event)
				? await computeSeatFacts(ctx, event, history)
				: {}),
		};
	} catch (error) {
		if (!(error instanceof ConvexError)) throw error;
		if (!stored) return "skipped";
		await ctx.db.delete(stored._id);
		return "removed";
	}
	await queueCurveRefresh(ctx, event, Date.now());
	if (!stored) {
		await ctx.db.insert("eventStats", computed);
		return "created";
	}
	if (hasSameNumbers(stored, computed)) return "unchanged";
	await ctx.db.replace(stored._id, computed);
	return "patched";
}

export async function patchAttendanceStats(
	ctx: MutationCtx,
	registration: Pick<Doc<"registrations">, "eventId" | "userId" | "attendanceStatus">,
	next: NonNullable<Doc<"registrations">["attendanceStatus"]>,
) {
	const stored = await findStatsRow(ctx, registration.eventId);
	if (!stored) return;
	const previous = registration.attendanceStatus;
	const isRegistrantCounted = stored.registrants.includes(registration.userId);
	const countNoShow = (status: typeof previous) => (status === "no_show" ? 1 : 0);
	const patch = {
		attendanceRecorded: stored.attendanceRecorded || isRegistrantCounted,
		showedUp:
			stored.showedUp +
			(isRegistrantCounted ? Number(hasShownUp(next)) - Number(hasShownUp(previous)) : 0),
		noShows: stored.noShows + (isRegistrantCounted ? countNoShow(next) - countNoShow(previous) : 0),
	};
	const event = await ctx.db.get(registration.eventId);
	const facts =
		event && event.eventStart <= Date.now() ? await tryComputeSeatFacts(ctx, event) : {};
	await ctx.db.patch(stored._id, { ...patch, ...facts });
}

async function tryComputeSeatFacts(ctx: QueryCtx, event: Doc<"events">) {
	try {
		return await computeSeatFacts(ctx, event, await loadRegistrationHistory(ctx, event._id));
	} catch (error) {
		if (error instanceof ConvexError) return {};
		throw error;
	}
}
