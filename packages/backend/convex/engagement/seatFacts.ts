import {
	finalSeatOf,
	REGISTRATION_LOG_FROM,
	REMINDER_LOG_FROM,
	type SeatEntry,
	tallyReminder,
	tallySeats,
} from "@workspace/shared/insight";
import { DAY_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { type registrationHistory, registrationsAt } from "./history";

const REMINDER_SCAN = 20;

type SeatFacts = Pick<
	Doc<"eventStats">,
	| "lateArrivals"
	| "noShowUsers"
	| "leadTimeBuckets"
	| "seatPathBuckets"
	| "offerOutcomes"
	| "reminderTally"
>;

async function twoDayReminderSent(ctx: QueryCtx, event: Doc<"events">) {
	const deliveries = ctx.db
		.query("eventReminderDeliveries")
		.withIndex("by_eventId_and_kind_and_sentAt", (q) =>
			q.eq("eventId", event._id).eq("kind", "twoDays").gte("sentAt", 0),
		);
	let scanned = 0;
	for await (const delivery of deliveries) {
		if (delivery.sent && delivery.eventStart === event.eventStart) return true;
		scanned += 1;
		if (scanned === REMINDER_SCAN) break;
	}
	return false;
}

export async function computeSeatFacts(
	ctx: QueryCtx,
	event: Doc<"events">,
	history: Awaited<ReturnType<typeof registrationHistory>>,
): Promise<SeatFacts> {
	const registered = history.registrations.filter((row) => row.status === "registered");
	const attendedOf = (row: Pick<Doc<"registrations">, "attendanceStatus">) =>
		row.attendanceStatus === "confirmed" || row.attendanceStatus === "late";
	const base = {
		lateArrivals: registered.filter((row) => row.attendanceStatus === "late").length,
		noShowUsers: registered
			.filter((row) => row.attendanceStatus === "no_show")
			.map((row) => row.userId),
	};
	const logged = event.registrationOpens >= REGISTRATION_LOG_FROM;
	const reminded = event.eventStart >= REMINDER_LOG_FROM;
	if (!logged) return base;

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
	const { lead, gotSeat } = tallySeats(event.eventStart, seats);
	const offers = [
		history.entries.filter((entry) => entry.change === "accepted").length,
		history.entries.filter((entry) => entry.change === "expired").length,
		history.entries.filter(
			(entry) => entry.change === "unregistered" && entry.fromStatus === "pending",
		).length,
	];
	if (!reminded)
		return { ...base, leadTimeBuckets: lead, seatPathBuckets: gotSeat, offerOutcomes: offers };

	const heldTwoDaysBefore = new Set(
		registrationsAt(history, event.eventStart - 2 * DAY_MS)
			.filter((row) => row.status === "registered")
			.map((row) => row.userId as string),
	);
	const sent = await twoDayReminderSent(ctx, event);
	return {
		...base,
		leadTimeBuckets: lead,
		seatPathBuckets: gotSeat,
		offerOutcomes: offers,
		reminderTally: tallyReminder(
			sent ? 0 : 1,
			heldTwoDaysBefore,
			new Map(registered.map((row) => [row.userId as string, attendedOf(row)])),
		),
	};
}
