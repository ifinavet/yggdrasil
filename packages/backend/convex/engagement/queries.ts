import { DAY_MS, MINUTE_MS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { findOrganizerRole } from "../events/helper";
import { createCompanyLoader, loadCompanyWithLogo } from "../events/queries";
import {
	isReviewedReminder,
	REMINDER_KINDS,
	REMINDER_LEAD_TIMES,
	type ReminderKind,
} from "../events/reminders/schedule";
import { type QueryCtx, query } from "../functions";
import { findStudentByUser } from "../users/students/helper";
import { addStudyYear } from "./audience";
import { type AnalyticsRegistration, loadRegistrationHistory } from "./history";
import {
	buildActivityBuckets,
	calculateActivityWindowMs,
	calculateSeatDelta,
	interpolateCurve,
	PACE_GRID,
	projectFill,
	WAVE_RULE,
} from "./metrics";
import { type AlertRule, isActiveRule } from "./schema";
import {
	buildSnapshot,
	listUpcomingEvents,
	loadLiveState,
	loadPastCurves,
	MAX_REGISTRATIONS_PER_EVENT,
	MIN_FORECAST_EVENTS,
} from "./snapshot";

const UPCOMING_EVENTS = 30;
const ACTIVE_ALERTS = 20;
const LOG_LOOKBACK = 200;
const ACTIVITY_LOG_LIMIT = 2 * MAX_REGISTRATIONS_PER_EVENT;
const FOLLOW_UP_WINDOW_MS = 10 * MINUTE_MS;
const MAX_STUDENTS = 5000;
export const GRADUATE_WINDOW_MS = 365 * DAY_MS;

export const upcoming = query({
	args: { now: v.number() },
	handler: async (ctx, { now }) => {
		const user = await requireRole(ctx, internalRoles);
		const loadCompany = createCompanyLoader(ctx);
		const events = await Promise.all(
			(await listUpcomingEvents(ctx, now, UPCOMING_EVENTS)).map(async (event) => {
				const live = await loadLiveState(ctx, event, now);
				const company = await loadCompany(event.hostingCompany);
				return {
					_id: event._id,
					title: event.title,
					companyName: company.name,
					companyLogoUrl: company.logoUrl,
					viewerRole: await findOrganizerRole(ctx, event._id, user._id),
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
		return { events, alerts: await loadActiveAlerts(ctx, now) };
	},
});

async function loadActiveAlerts(ctx: QueryCtx, now: number) {
	const alerts = await ctx.db
		.query("engagementAlerts")
		.withIndex("by_dismissedAt_and_triggeredAt", (q) => q.eq("dismissedAt", undefined))
		.order("desc")
		.take(ACTIVE_ALERTS);
	const alertEvents = await Promise.all(
		alerts.map(async (alert) => ({ alert, event: await ctx.db.get(alert.eventId) })),
	);
	return Promise.all(
		alertEvents.flatMap(({ alert, event }) =>
			event !== null && event.eventStart > now && isActiveRule(alert.rule)
				? [attachAlertActivity(ctx, alert, event, now, alert.rule)]
				: [],
		),
	);
}

async function attachAlertActivity(
	ctx: QueryCtx,
	alert: Doc<"engagementAlerts">,
	event: Doc<"events">,
	now: number,
	rule: AlertRule,
) {
	const entries = await ctx.db
		.query("registrationLog")
		.withIndex("by_eventId_and_at", (q) =>
			q.eq("eventId", event._id).gt("at", now - calculateActivityWindowMs(rule)),
		)
		.take(ACTIVITY_LOG_LIMIT);
	return {
		_id: alert._id,
		eventId: alert.eventId,
		rule,
		summary: alert.summary,
		detail: alert.detail,
		triggeredAt: alert.triggeredAt,
		activity: buildActivityBuckets(entries, rule, event.registrationOpens, now),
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
		const waveEntries = unregistrations.filter((entry) => entry.at > latest - WAVE_RULE.windowMs);

		const entries = await Promise.all(
			waveEntries.map(async (entry) => {
				const student = await findStudentByUser(ctx, entry.userId);
				const movedTo = await findFollowUpEvent(ctx, entry);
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
			topDestination: findTopDestination(entries),
			followUpMinutes: FOLLOW_UP_WINDOW_MS / MINUTE_MS,
		};
	},
});

async function findFollowUpEvent(ctx: QueryCtx, entry: Doc<"registrationLog">) {
	const laterEntries = await ctx.db
		.query("registrationLog")
		.withIndex("by_userId_and_at", (q) =>
			q
				.eq("userId", entry.userId)
				.gt("at", entry.at)
				.lte("at", entry.at + FOLLOW_UP_WINDOW_MS),
		)
		.take(10);
	const followUpEntry = laterEntries.find(
		(candidate) =>
			candidate.eventId !== entry.eventId &&
			(candidate.change === "registered" || candidate.change === "waitlisted"),
	);
	if (!followUpEntry) return null;
	const event = await ctx.db.get(followUpEntry.eventId);
	return event ? { eventId: event._id, title: event.title } : null;
}

function findTopDestination(
	entries: { movedTo: { eventId: Id<"events">; title: string } | null }[],
) {
	const counts = new Map<Id<"events">, { title: string; count: number }>();
	for (const { movedTo } of entries) {
		if (!movedTo) continue;
		const destination = counts.get(movedTo.eventId) ?? { title: movedTo.title, count: 0 };
		counts.set(movedTo.eventId, { ...destination, count: destination.count + 1 });
	}
	return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}

async function findFirstSendTime(
	ctx: QueryCtx,
	event: Doc<"events">,
	kind: ReminderKind,
	now: number,
) {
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

async function loadReminderMarkers(ctx: QueryCtx, event: Doc<"events">, now: number) {
	const markers = await Promise.all(
		REMINDER_KINDS.map(async (kind) => {
			const batch = await ctx.db
				.query("eventReminders")
				.withIndex("by_eventId_and_kind", (q) => q.eq("eventId", event._id).eq("kind", kind))
				.unique();
			const sentAt = await findFirstSendTime(ctx, event, kind, now);
			const queuedAt = batch && batch.queuedAt <= now ? batch.queuedAt : undefined;
			const scheduledAt = event.eventStart - REMINDER_LEAD_TIMES[kind];
			if (
				sentAt === undefined &&
				queuedAt === undefined &&
				(!event.remindersEnabled || !isReviewedReminder(kind))
			)
				return null;
			const markedAt = sentAt ?? queuedAt ?? scheduledAt;
			if (markedAt < event.registrationOpens || markedAt >= event.eventStart) return null;
			let status = scheduledAt > now ? "Planlagt" : "Ingen registrert utsending";
			if (queuedAt !== undefined) status = "Satt i kø";
			if (sentAt !== undefined) status = "Utsending startet";
			return {
				kind,
				at: markedAt,
				progress:
					(markedAt - event.registrationOpens) / (event.eventStart - event.registrationOpens),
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
		const snapshot = await buildSnapshot(
			ctx,
			event,
			now,
			await loadPastCurves(ctx, Math.min(now, event.eventStart)),
		);
		const limit = event.participationLimit;
		const isProjecting =
			snapshot.progress > 0 &&
			snapshot.progress < 1 &&
			snapshot.registered > 0 &&
			(snapshot.baseline?.size ?? 0) >= MIN_FORECAST_EVENTS;
		const projected = isProjecting ? Math.round(snapshot.projectedFill * limit) : null;
		const { entries } = await loadRegistrationHistory(ctx, eventId);
		const span = event.eventStart - event.registrationOpens;
		const countSignups = (progress: number) =>
			Math.max(
				0,
				calculateSeatDelta(
					entries.filter(({ at }) => at <= event.registrationOpens + span * progress),
				),
			);
		const calculateExpectedCount = (progress: number) =>
			snapshot.baseline
				? Math.round(interpolateCurve(snapshot.baseline.curve, progress) * limit)
				: null;
		const calculateProjectedCount = (progress: number) => {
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
				expected: calculateExpectedCount(progress),
				actual: progress <= snapshot.progress ? countSignups(progress) : null,
				projected: calculateProjectedCount(progress),
			}));

		const company = await loadCompanyWithLogo(ctx, event.hostingCompany);
		return {
			title: event.title,
			companyName: company.name,
			companyLogoUrl: company.logoUrl,
			limit,
			registered: snapshot.registered,
			progress: snapshot.progress,
			projected,
			typical: calculateExpectedCount(1),
			baselineSize: snapshot.baseline?.size ?? 0,
			reminders: await loadReminderMarkers(ctx, event, now),
			points,
		};
	},
});

async function loadActivePopulation(ctx: QueryCtx, now: number) {
	const [activeStudents, recentlyGraduated] = await Promise.all([
		ctx.db
			.query("students")
			.withIndex("by_graduatedAt", (q) => q.eq("graduatedAt", undefined))
			.take(MAX_STUDENTS + 1),
		ctx.db
			.query("students")
			.withIndex("by_graduatedAt", (q) => q.gt("graduatedAt", now - GRADUATE_WINDOW_MS))
			.take(MAX_STUDENTS + 1),
	]);
	if (activeStudents.length > MAX_STUDENTS || recentlyGraduated.length > MAX_STUDENTS) {
		throw new ConvexError("For mange aktive studenter til å beregne målgruppen.");
	}
	return [...activeStudents, ...recentlyGraduated];
}

export function createStudentLookup(
	ctx: QueryCtx,
	now: number,
	cachedStudents: readonly Doc<"students">[] = [],
) {
	const lookups = new Map<Id<"users">, Promise<Doc<"students"> | null>>(
		cachedStudents.map((student) => [student.userId, Promise.resolve(student)]),
	);
	const lookup = (userId: Id<"users">) => {
		const cached = lookups.get(userId) ?? findStudentByUser(ctx, userId);
		lookups.set(userId, cached);
		return cached;
	};
	return async (registrations: readonly Pick<AnalyticsRegistration, "userId">[]) => {
		const userIds = [...new Set(registrations.map((registration) => registration.userId))];
		const students = await Promise.all(userIds.map(lookup));
		const studentByUserId = new Map(
			students.filter((student) => student !== null).map((student) => [student.userId, student]),
		);
		return addStudyYear(
			registrations
				.map((registration) => studentByUserId.get(registration.userId))
				.filter((student) => student !== undefined),
			now,
		);
	};
}

export async function loadStudentDirectory(ctx: QueryCtx, now: number) {
	const active = await loadActivePopulation(ctx, now);
	return {
		population: addStudyYear(active, now),
		findStudents: createStudentLookup(ctx, now, active),
	};
}
