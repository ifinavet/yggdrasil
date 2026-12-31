import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { purge } from "../../deletions/database";
import { logRegistrationChange, refreshTouched, type TouchedEvents } from "../../engagement/log";
import { internalMutation, type MutationCtx } from "../../functions";
import { findRecipientEmail, hasStarted } from "../helper";
import { fillOpenSeats } from "../registrations/mutations";
import { countHeldSeats } from "../registrations/seats";
import { OFFER_ANSWER_WINDOW_MS } from "./offer";

const EVENTS_PER_BATCH = 50;

export const checkPendingRegistrations = internalMutation({
	args: { cursor: v.optional(v.string()), now: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const now = args.now ?? Date.now();

		const page = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) => q.gt("eventStart", now))
			.paginate({ cursor: args.cursor ?? null, numItems: EVENTS_PER_BATCH });
		const eventsWithOpenRegistrations = page.page.filter(
			(event) => event.published && !event.externalUrl && event.registrationOpens <= now,
		);

		const touched: TouchedEvents = new Set();
		for (const event of eventsWithOpenRegistrations) {
			const pendingRegistrations = await ctx.db
				.query("registrations")
				.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
					q.eq("eventId", event._id).eq("status", "pending"),
				)
				.order("asc")
				.collect();

			const expiredRegistrations = pendingRegistrations.filter(
				(registration) => now - registration.registrationTime > OFFER_ANSWER_WINDOW_MS,
			);
			if (expiredRegistrations.length === 0) continue;

			for (const registration of expiredRegistrations) {
				await ctx.db.patch(registration._id, {
					status: "waitlist",
					registrationTime: now,
				});
				await logRegistrationChange(ctx, registration, "expired", now, touched);
			}

			await fillOpenSeats(ctx, event, touched);
		}
		await refreshTouched(ctx, touched);

		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.events.waitlist.mutations.checkPendingRegistrations,
				{ cursor: page.continueCursor, now },
			);
		}
	},
});

export const clearUnseatedRegistrations = internalMutation({
	handler: async (ctx) => {
		const now = Date.now();
		const startOfDay = new Date(now);
		startOfDay.setHours(0, 0, 0, 0);
		const endOfDay = new Date(now);
		endOfDay.setHours(23, 59, 59, 999);

		const eventsToClear = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) =>
				q.gte("eventStart", startOfDay.getTime()).lte("eventStart", endOfDay.getTime()),
			)
			.collect();

		const touched: TouchedEvents = new Set();
		await Promise.all(eventsToClear.map((event) => clearEvent(ctx, event, now, touched)));
		await refreshTouched(ctx, touched);
	},
});

export const clearEventWaitlist = internalMutation({
	args: { eventId: v.id("events") },
	returns: v.null(),
	handler: async (ctx, { eventId }) => {
		const event = await ctx.db.get(eventId);
		if (!event) return;
		const touched: TouchedEvents = new Set();
		await clearEvent(ctx, event, Date.now(), touched);
		await refreshTouched(ctx, touched);
	},
});

async function clearEvent(
	ctx: MutationCtx,
	event: Doc<"events">,
	now: number,
	touched: TouchedEvents,
) {
	if (hasStarted(event)) return;

	const registrations = await ctx.db
		.query("registrations")
		.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
		.collect();
	const openSeats =
		event.participationLimit - registrations.filter((reg) => reg.status === "registered").length;
	if (openSeats <= 0) return;

	const availablePlaces = openSeats - (await countHeldSeats(ctx, event._id));
	if (availablePlaces <= 0) {
		await ctx.scheduler.runAfter(
			UNDO_WINDOW_MS,
			internal.events.waitlist.mutations.clearEventWaitlist,
			{ eventId: event._id },
		);
		return;
	}

	await ctx.db.patch(event._id, { waitlistClearedAt: now });

	const notified = new Set<string>();
	for (const reg of registrations.filter((reg) => reg.status !== "registered")) {
		const user = await ctx.db.get(reg.userId);
		if (!user || user.deleted) {
			await purge(ctx, reg._id);
			await logRegistrationChange(ctx, reg, "cleared", now, touched);
			continue;
		}

		const participantEmail = await findRecipientEmail(ctx, event._id, user);
		if (!notified.has(participantEmail)) {
			notified.add(participantEmail);
			await ctx.scheduler.runAfter(0, internal.emails.sendOpenSeatEmail, {
				participantEmail,
				eventId: event._id,
				eventTitle: event.title,
				availableSeats: availablePlaces,
			});
		}

		await purge(ctx, reg._id);
		await logRegistrationChange(ctx, reg, "cleared", now, touched);
	}
}

export { clearUnseatedRegistrations as clearWaitlistAndPending };
