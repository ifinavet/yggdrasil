import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { getCurrentUser } from "../../auth/currentUser";
import { internalQuery, type QueryCtx, query } from "../../functions";
import { findContactEmail } from "../../iam/accounts";
import { getMidgardOrigin } from "../../lib/origins";
import { formatFullName } from "../../users/names";
import { loadHeldPosition } from "../../users/organization/heldPosition";
import { findInternalByUser } from "../../users/organization/helper";
import { findLeadOrganizer, findRecipientEmail, getEventByIdentifier } from "../helper";
import { REVIEWED_REMINDER_KIND } from "./schedule";

type Signature = { name: string; position?: string; email: string };

const FALLBACK_SIGNATURE: Signature = { name: "Navet", email: EVENT_CONTACT_EMAIL };

export const getEventReminders = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Arrangementet finnes ikke.");
		const [reminder, info] = await Promise.all([
			findReviewedReminder(ctx, eventId),
			loadReminderInfo(ctx, eventId),
		]);
		const approver = reminder?.approvedBy && (await ctx.db.get(reminder.approvedBy));
		return {
			sendable: event.published && !event.externalEvent && event.eventStart > Date.now(),
			info,
			approvedAt: reminder?.queuedAt ?? null,
			approvedBy: approver ? formatFullName(approver) : null,
			delivered: reminder ? await hasDeliveredReviewedReminder(ctx, eventId) : false,
		};
	},
});

export function findReviewedReminder(ctx: QueryCtx, eventId: Id<"events">) {
	return ctx.db
		.query("eventReminders")
		.withIndex("by_eventId_and_kind", (q) =>
			q.eq("eventId", eventId).eq("kind", REVIEWED_REMINDER_KIND),
		)
		.unique();
}

export async function hasDeliveredReviewedReminder(ctx: QueryCtx, eventId: Id<"events">) {
	const deliveries = await ctx.db
		.query("eventReminderDeliveries")
		.withIndex("by_eventId_and_kind_and_userId", (q) =>
			q.eq("eventId", eventId).eq("kind", REVIEWED_REMINDER_KIND),
		)
		.take(500);
	return deliveries.some(({ sent }) => sent);
}

export async function listReminderRecipients(ctx: QueryCtx, eventId: Id<"events">) {
	const registrations = await ctx.db
		.query("registrations")
		.withIndex("by_eventIdStatusAndRegistrationTime", (index) =>
			index.eq("eventId", eventId).eq("status", "registered"),
		)
		.take(500);
	const users = await Promise.all(registrations.map(({ userId }) => ctx.db.get(userId)));
	const recipients = await Promise.all(
		users
			.filter((user): user is Doc<"users"> => user !== null && !user.deleted)
			.map(async (user) => ({
				userId: user._id,
				email: await findRecipientEmail(ctx, eventId, user),
			})),
	);
	const addresses = recipients.map(({ email }) => email);
	return recipients.filter(({ email }, index) => addresses.indexOf(email) === index);
}

export async function loadReminderInfo(ctx: QueryCtx, eventId: Id<"events">) {
	const info = await ctx.db
		.query("eventReminderInfo")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.unique();
	return info?.text ?? "";
}

export const getOwnReminderInfo = query({
	args: { eventIdentifier: v.string() },
	handler: async (ctx, { eventIdentifier }) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;
		const event = await getEventByIdentifier(ctx, eventIdentifier);
		const registration = await ctx.db
			.query("registrations")
			.withIndex("by_eventId_and_userId", (q) => q.eq("eventId", event._id).eq("userId", user._id))
			.first();
		if (registration?.status !== "registered") return null;
		return (await loadReminderInfo(ctx, event._id)) || null;
	},
});

function buildPublicEventUrl(event: Doc<"events">) {
	return `${getMidgardOrigin()}/events/${event._id}`;
}

export const emailContext = internalQuery({
	args: { eventId: v.id("events") },
	handler: (ctx, { eventId }) => loadEmailContext(ctx, eventId),
});

export const previewContext = internalQuery({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		return loadEmailContext(ctx, eventId);
	},
});

async function loadEmailContext(ctx: QueryCtx, eventId: Id<"events">) {
	const event = await ctx.db.get(eventId);
	if (!event?.published || event.externalEvent) return null;
	if (event.eventStart <= Date.now()) return null;
	const company = await ctx.db.get(event.hostingCompany);
	if (!company) return null;
	return {
		company: company.name,
		eventStart: event.eventStart,
		time: formatOsloDate(event.eventStart, DATE_PATTERNS.dateTime),
		location: event.location,
		info: await loadReminderInfo(ctx, eventId),
		eventUrl: buildPublicEventUrl(event),
		signature: await buildReminderSignature(ctx, eventId),
		recipients: await listReminderRecipients(ctx, eventId),
	};
}

async function buildReminderSignature(ctx: QueryCtx, eventId: Id<"events">): Promise<Signature> {
	const user = await findLeadOrganizer(ctx, eventId);
	if (!user) return FALLBACK_SIGNATURE;
	const internal = await findInternalByUser(ctx, user._id);
	const position = internal && (await loadHeldPosition(ctx, internal));
	return {
		name: formatFullName(user),
		position: position?.name,
		email: position?.email ?? (await findContactEmail(ctx, user._id, user.email)),
	};
}
