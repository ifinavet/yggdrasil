import {
	DAY_MS,
	type EventSemester,
	eventSemesterOf,
	eventSemesterRange,
	formatOsloDate,
	MINUTE_MS,
	WORKDAYS,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { internalRoles, requireRole } from "../auth/accessRights";
import { eventsInSemester, organizerRoleOf } from "../events/helper";
import { companyLoader, companyWithLogo } from "../events/queries";
import {
	REMINDER_KINDS,
	REMINDER_LEAD_TIMES,
	type ReminderKind,
	reminderPlanned,
} from "../events/reminders/schedule";
import { withStudyYear } from "./audience";
import { type AnalyticsRegistration, registrationHistory } from "./history";
import {
	activityBuckets,
	activityWindowMs,
	PACE_GRID,
	projectFill,
	seatDelta,
	valueAt,
	WAVE_RULE,
} from "./metrics";
import { type AlertRule, isActiveRule } from "./schema";
import {
	liveStateOf,
	MAX_REGISTRATIONS_PER_EVENT,
	MIN_FORECAST_EVENTS,
	pastCurvesBefore,
	snapshotOf,
	upcomingEvents,
} from "./snapshot";
import { eventStatsAt, statsRowsBetween } from "./stats";

const UPCOMING_EVENTS = 30;
const ACTIVE_ALERTS = 20;
const LOG_LOOKBACK = 200;
const ACTIVITY_LOG_LIMIT = 2 * MAX_REGISTRATIONS_PER_EVENT;
const FOLLOW_UP_WINDOW_MS = 10 * MINUTE_MS;
const MAX_STUDENTS = 5000;
const GRADUATE_WINDOW_MS = 365 * DAY_MS;
const TOP_COMPANIES = 8;

export const upcoming = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const user = await requireRole(ctx, internalRoles);
		const companyOf = companyLoader(ctx);
		const events = await Promise.all(
			(await upcomingEvents(ctx, now, UPCOMING_EVENTS)).map(async (event) => {
				const live = await liveStateOf(ctx, event, now);
				const company = await companyOf(event.hostingCompany);
				return {
					_id: event._id,
					title: event.title,
					companyName: company.name,
					companyLogoUrl: company.logoUrl,
					myRole: await organizerRoleOf(ctx, event._id, user._id),
					eventStart: event.eventStart,
					registrationOpens: event.registrationOpens,
					participationLimit: event.participationLimit,
					registered: live.registered,
					waitlist: live.waitlist,
					delta24h: live.delta24h,
					status: live.status,
				};
			}),
		);
		return { events, alerts: await activeAlerts(ctx, now) };
	},
});

async function activeAlerts(ctx: QueryCtx, now: number) {
	const alerts = await ctx.db
		.query("engagementAlerts")
		.withIndex("by_dismissedAt_and_triggeredAt", (q) => q.eq("dismissedAt", undefined))
		.order("desc")
		.take(ACTIVE_ALERTS);
	const withEvents = await Promise.all(
		alerts.map(async (alert) => ({ alert, event: await ctx.db.get(alert.eventId) })),
	);
	return Promise.all(
		withEvents.flatMap(({ alert, event }) =>
			event !== null && event.eventStart > now && isActiveRule(alert.rule)
				? [withActivity(ctx, alert, event, now, alert.rule)]
				: [],
		),
	);
}

async function withActivity(
	ctx: QueryCtx,
	alert: Doc<"engagementAlerts">,
	event: Doc<"events">,
	now: number,
	rule: AlertRule,
) {
	const entries = await ctx.db
		.query("registrationLog")
		.withIndex("by_eventId_and_at", (q) =>
			q.eq("eventId", event._id).gt("at", now - activityWindowMs(rule)),
		)
		.take(ACTIVITY_LOG_LIMIT);
	return {
		_id: alert._id,
		eventId: alert.eventId,
		rule,
		summary: alert.summary,
		detail: alert.detail,
		triggeredAt: alert.triggeredAt,
		activity: activityBuckets(entries, rule, event.registrationOpens, now),
	};
}

export const unregisterLog = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const recent = await ctx.db
			.query("registrationLog")
			.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
			.order("desc")
			.take(LOG_LOOKBACK);
		const unregistrations = recent.filter((entry) => entry.change === "unregistered");
		const latest = unregistrations[0]?.at ?? 0;
		const inWindow = unregistrations.filter((entry) => entry.at > latest - WAVE_RULE.windowMs);

		const entries = await Promise.all(
			inWindow.map(async (entry) => {
				const student = await ctx.db
					.query("students")
					.withIndex("by_userId", (q) => q.eq("userId", entry.userId))
					.first();
				const movedTo = await followUpEvent(ctx, entry);
				return {
					_id: entry._id,
					at: entry.at,
					fromStatus: entry.fromStatus ?? null,
					studyProgram: student?.studyProgram ?? null,
					year: student?.year ?? null,
					movedTo,
				};
			}),
		);
		return {
			entries,
			topDestination: topDestination(entries),
			followUpMinutes: FOLLOW_UP_WINDOW_MS / MINUTE_MS,
		};
	},
});

async function followUpEvent(ctx: QueryCtx, entry: Doc<"registrationLog">) {
	const after = await ctx.db
		.query("registrationLog")
		.withIndex("by_userId_and_at", (q) =>
			q
				.eq("userId", entry.userId)
				.gt("at", entry.at)
				.lte("at", entry.at + FOLLOW_UP_WINDOW_MS),
		)
		.take(10);
	const next = after.find(
		(candidate) =>
			candidate.eventId !== entry.eventId &&
			(candidate.change === "registered" || candidate.change === "waitlisted"),
	);
	if (!next) return null;
	const event = await ctx.db.get(next.eventId);
	return event ? { eventId: event._id, title: event.title } : null;
}

function topDestination(entries: { movedTo: { eventId: Id<"events">; title: string } | null }[]) {
	const counts = new Map<Id<"events">, { title: string; count: number }>();
	for (const { movedTo } of entries) {
		if (!movedTo) continue;
		const current = counts.get(movedTo.eventId) ?? { title: movedTo.title, count: 0 };
		counts.set(movedTo.eventId, { ...current, count: current.count + 1 });
	}
	return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}

async function firstSentAt(ctx: QueryCtx, event: Doc<"events">, kind: ReminderKind, now: number) {
	const deliveries = ctx.db
		.query("eventReminderDeliveries")
		.withIndex("by_eventId_and_kind_and_sentAt", (q) =>
			q.eq("eventId", event._id).eq("kind", kind).gte("sentAt", 0).lte("sentAt", now),
		);
	let scanned = 0;
	for await (const delivery of deliveries) {
		if (delivery.sent && delivery.eventStart === event.eventStart) return delivery.sentAt;
		scanned += 1;
		if (scanned === MAX_REGISTRATIONS_PER_EVENT) break;
	}
	return undefined;
}

async function reminderMarkers(ctx: QueryCtx, event: Doc<"events">, now: number) {
	const markers = await Promise.all(
		REMINDER_KINDS.map(async (kind) => {
			const batch = await ctx.db
				.query("eventReminders")
				.withIndex("by_eventId_and_kind", (q) => q.eq("eventId", event._id).eq("kind", kind))
				.unique();
			const sentAt = await firstSentAt(ctx, event, kind, now);
			const queuedAt = batch && batch.queuedAt <= now ? batch.queuedAt : undefined;
			const scheduledAt = event.eventStart - REMINDER_LEAD_TIMES[kind];
			if (
				sentAt === undefined &&
				queuedAt === undefined &&
				(!event.remindersEnabled || !reminderPlanned(kind))
			)
				return null;
			const at = sentAt ?? queuedAt ?? scheduledAt;
			if (at < event.registrationOpens || at >= event.eventStart) return null;
			let status = scheduledAt > now ? "Planlagt" : "Ingen registrert utsending";
			if (queuedAt !== undefined) status = "Satt i kø";
			if (sentAt !== undefined) status = "Utsending startet";
			return {
				kind,
				at,
				progress: (at - event.registrationOpens) / (event.eventStart - event.registrationOpens),
				status,
				planned: sentAt === undefined && queuedAt === undefined,
			};
		}),
	);
	return markers.filter((marker) => marker !== null);
}

export const paceCurve = query({
	args: { eventId: v.id("events"), now: v.number() },
	handler: async (ctx, { eventId, now }) => {
		await requireRole(ctx, internalRoles);
		const event = await ctx.db.get(eventId);
		if (!event) return null;
		const snapshot = await snapshotOf(
			ctx,
			event,
			now,
			await pastCurvesBefore(ctx, Math.min(now, event.eventStart)),
		);
		const limit = event.participationLimit;
		const projecting =
			snapshot.progress > 0 &&
			snapshot.progress < 1 &&
			snapshot.registered > 0 &&
			(snapshot.baseline?.size ?? 0) >= MIN_FORECAST_EVENTS;
		const projected = projecting ? Math.round(snapshot.projectedFill * limit) : null;
		const { entries } = await registrationHistory(ctx, eventId);
		const span = event.eventStart - event.registrationOpens;
		const countAt = (progress: number) =>
			Math.max(
				0,
				seatDelta(entries.filter(({ at }) => at <= event.registrationOpens + span * progress)),
			);
		const expectedAt = (progress: number) =>
			snapshot.baseline ? Math.round(valueAt(snapshot.baseline.curve, progress) * limit) : null;
		const projectedAt = (progress: number) => {
			if (projected === null) return null;
			if (progress === snapshot.progress) return snapshot.registered;
			if (progress < snapshot.progress) return null;
			return Math.round(
				projectFill(
					snapshot.demandFill,
					snapshot.progress,
					snapshot.baseline?.curve ?? null,
					progress,
				) * limit,
			);
		};

		const points = [
			...PACE_GRID.filter((progress) => progress !== snapshot.progress),
			snapshot.progress,
		]
			.sort((a, b) => a - b)
			.map((progress) => ({
				progress,
				at: event.registrationOpens + span * progress,
				expected: expectedAt(progress),
				actual: progress <= snapshot.progress ? countAt(progress) : null,
				projected: projectedAt(progress),
			}));

		const company = await companyWithLogo(ctx, event.hostingCompany);
		return {
			title: event.title,
			companyName: company.name,
			companyLogoUrl: company.logoUrl,
			limit,
			registered: snapshot.registered,
			progress: snapshot.progress,
			projected,
			typical: expectedAt(1),
			baselineSize: snapshot.baseline?.size ?? 0,
			reminders: await reminderMarkers(ctx, event, now),
			points,
		};
	},
});

export type SemesterEvent = {
	event: Doc<"events">;
	registrants: Id<"users">[];
};

export async function semesterEvents(
	ctx: QueryCtx,
	key: { semester: EventSemester; year: number },
	now: number,
) {
	const events = (await eventsInSemester(ctx, key.semester, key.year)).filter(
		(event) =>
			event.published &&
			!event.externalEvent &&
			event.participationLimit > 0 &&
			event.registrationOpens <= now,
	);
	const { start, end } = eventSemesterRange(key.semester, key.year);
	const storedRows = await statsRowsBetween(ctx, start, end);
	return await Promise.all(
		events.map(async (event): Promise<SemesterEvent> => {
			const stats = await eventStatsAt(
				ctx,
				event,
				Number.POSITIVE_INFINITY,
				storedRows.get(event._id) ?? null,
			);
			return { event, registrants: stats.registrants };
		}),
	);
}

async function activePopulation(ctx: QueryCtx, now: number) {
	const [current, recentlyGraduated] = await Promise.all([
		ctx.db
			.query("students")
			.withIndex("by_graduatedAt", (q) => q.eq("graduatedAt", undefined))
			.take(MAX_STUDENTS + 1),
		ctx.db
			.query("students")
			.withIndex("by_graduatedAt", (q) => q.gt("graduatedAt", now - GRADUATE_WINDOW_MS))
			.take(MAX_STUDENTS + 1),
	]);
	if (current.length > MAX_STUDENTS || recentlyGraduated.length > MAX_STUDENTS) {
		throw new ConvexError("For mange aktive studenter til å beregne målgruppen.");
	}
	return [...current, ...recentlyGraduated];
}

export function studentLookup(ctx: QueryCtx, now: number, known: readonly Doc<"students">[] = []) {
	const lookups = new Map<Id<"users">, Promise<Doc<"students"> | null>>(
		known.map((student) => [student.userId, Promise.resolve(student)]),
	);
	const lookup = (userId: Id<"users">) => {
		const cached =
			lookups.get(userId) ??
			ctx.db
				.query("students")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.first();
		lookups.set(userId, cached);
		return cached;
	};
	return async (registrations: readonly Pick<AnalyticsRegistration, "userId">[]) => {
		const userIds = [...new Set(registrations.map((registration) => registration.userId))];
		const students = await Promise.all(userIds.map(lookup));
		const byUser = new Map(
			students.filter((student) => student !== null).map((student) => [student.userId, student]),
		);
		return withStudyYear(
			registrations
				.map((registration) => byUser.get(registration.userId))
				.filter((student) => student !== undefined),
			now,
		);
	};
}

export async function studentDirectory(ctx: QueryCtx, now: number) {
	const active = await activePopulation(ctx, now);
	return {
		population: withStudyYear(active, now),
		studentsOf: studentLookup(ctx, now, active),
	};
}

export async function logStartedAt(ctx: QueryCtx) {
	const first = await ctx.db.query("registrationLog").first();
	return first?._creationTime ?? null;
}
