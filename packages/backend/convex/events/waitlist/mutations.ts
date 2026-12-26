import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { DAY_MS, HOUR_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { purge } from "../../deletions/database";
import { logRegistrationChange, refreshTouched, type TouchedEvents } from "../../engagement/log";
import { internalMutation, type MutationCtx } from "../../functions";
import { fillOpenSeats } from "../registrations/mutations";
import { countHeldSeats } from "../registrations/seats";
import { OFFER_ANSWER_WINDOW_MS } from "./offer";

/**
 * Checks pending registrations and reoffers seats when the response window expires.
 *
 * @returns {Promise<void>} - Resolves when all pending registrations have been processed.
 */
export const checkPendingRegistrations = internalMutation({
	handler: async (ctx) => {
		const now = Date.now();

		// Get all event where we care if there are any pending registrations.
		// We only care about the one where registration is open and it is less than one hours since the event has started
		// This is to offset for the fact that the cron only runs every two hours.
		const eventsWithOpenRegistrations = await ctx.db
			.query("events")
			.withIndex("by_registrationOpens", (q) =>
				q.gte("registrationOpens", now - 30 * DAY_MS).lte("registrationOpens", now),
			)
			.filter((q) => q.gte(q.field("eventStart"), now - HOUR_MS))
			.filter((q) => q.eq(q.field("externalUrl"), ""))
			.filter((q) => q.eq(q.field("published"), true))
			.collect();

		// Expire stale offers first, then fill every freed seat once per event.
		// Running this sequentially keeps each event's waitlist promotions in order,
		// so several offers expiring in the same run each free a seat for someone new.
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

			// Move to the back of the waitlist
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
	},
});

/**
 * Clears waitlist and pending registrations for today's events and sends free-for-all emails.
 *
 * @returns {Promise<void>} - Resolves when the affected registrations have been cleared.
 */
export const clearWaitlistAndPending = internalMutation({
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
		if (!event) return null;
		const touched: TouchedEvents = new Set();
		await clearEvent(ctx, event, Date.now(), touched);
		await refreshTouched(ctx, touched);
		return null;
	},
});

async function clearEvent(
	ctx: MutationCtx,
	event: Doc<"events">,
	now: number,
	touched: TouchedEvents,
) {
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

	// Delete and notify the students on the waitlist
	for (const reg of registrations.filter((reg) => reg.status !== "registered")) {
		const user = await ctx.db.get(reg.userId);
		if (!user || user.deleted) {
			await purge(ctx, reg._id);
			await logRegistrationChange(ctx, reg, "cleared", now, touched);
			continue;
		}

		// Notify registrant of the free-for all
		await ctx.scheduler.runAfter(0, internal.emails.sendFreeForAll, {
			participantEmail: user.email,
			eventId: event._id,
			eventTitle: event.title,
			availableSeats: availablePlaces,
		});

		// Delete registrations
		await purge(ctx, reg._id);
		await logRegistrationChange(ctx, reg, "cleared", now, touched);
	}
}
