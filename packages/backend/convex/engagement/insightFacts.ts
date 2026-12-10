import {
	finalSeatOf,
	reminderGroupOf,
	type SeatEntry,
	tallyReminder,
	tallySeats,
} from "@workspace/shared/insight";
import { DAY_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { registrationHistory, registrationsAt } from "./history";

const REMINDER_SCAN = 20;

async function twoDayReminderSent(ctx: QueryCtx, event: Doc<"events">) {
	const deliveries = ctx.db
		.query("eventReminderDeliveries")
		.withIndex("by_eventId_and_kind_and_sentAt", (q) =>
			q.eq("eventId", event._id).eq("kind", "twoDays"),
		);
	let scanned = 0;
	for await (const delivery of deliveries) {
		if (delivery.sent && delivery.eventStart === event.eventStart) return true;
		scanned += 1;
		if (scanned === REMINDER_SCAN) break;
	}
	return false;
}

async function reminderTrackedSince(ctx: QueryCtx) {
	const first = await ctx.db.query("eventReminderDeliveries").first();
	return first?._creationTime ?? null;
}

export async function computeInsightFacts(ctx: QueryCtx, event: Doc<"events">) {
	const history = await registrationHistory(ctx, event._id);
	const registered = history.registrations.filter((row) => row.status === "registered");
	const attendedOf = (row: Pick<Doc<"registrations">, "attendanceStatus">) =>
		row.attendanceStatus === "confirmed" || row.attendanceStatus === "late";

	const entriesByUser = new Map<Id<"users">, SeatEntry[]>();
	for (const entry of history.entries) {
		const entries = entriesByUser.get(entry.userId) ?? [];
		entries.push({
			at: entry.at,
			change: entry.change,
			logged: history.loggedUsers.has(entry.userId),
		});
		entriesByUser.set(entry.userId, entries);
	}

	const seats = registered.map((row) => ({
		attended: attendedOf(row),
		seat: finalSeatOf(entriesByUser.get(row.userId) ?? []),
	}));
	const heldTwoDaysBefore = new Set(
		registrationsAt(history, event.eventStart - 2 * DAY_MS)
			.filter((row) => row.status === "registered")
			.map((row) => row.userId as string),
	);
	const group = reminderGroupOf({
		sent: await twoDayReminderSent(ctx, event),
		trackedSince: await reminderTrackedSince(ctx),
		eventStart: event.eventStart,
	});
	const { lead, gotSeat } = tallySeats(event.eventStart, seats);

	return {
		eventId: event._id,
		eventStart: event.eventStart,
		fullyRecorded:
			registered.length > 0 && registered.every((row) => row.attendanceStatus !== undefined),
		lead,
		gotSeat,
		reminder: tallyReminder(
			group,
			heldTwoDaysBefore,
			new Map(registered.map((row) => [row.userId as string, attendedOf(row)])),
		),
		attendedUsers: registered.filter(attendedOf).map((row) => row.userId),
		noShowUsers: registered
			.filter((row) => row.attendanceStatus === "no_show")
			.map((row) => row.userId),
	};
}

export async function refreshInsightFacts(ctx: MutationCtx, eventId: Id<"events">) {
	const event = await ctx.db.get(eventId);
	const stored = await ctx.db
		.query("eventInsight")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
	if (!event) {
		if (stored) await ctx.db.delete(stored._id);
		return;
	}
	const facts = await computeInsightFacts(ctx, event);
	if (stored) await ctx.db.replace(stored._id, facts);
	else await ctx.db.insert("eventInsight", facts);
}
