import {
	getFinalSeat,
	REGISTRATION_LOG_START,
	REMINDER_LOG_START,
	type SeatEntry,
	tallyReminder,
	tallySeats,
} from "@workspace/shared/insight";
import { DAY_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { hasShownUp } from "../events/registrations/helpers";
import type { QueryCtx } from "../functions";
import { type loadRegistrationHistory, replayRegistrations } from "./history";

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

async function hasSentTwoDayReminder(ctx: QueryCtx, event: Doc<"events">) {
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
	history: Awaited<ReturnType<typeof loadRegistrationHistory>>,
): Promise<SeatFacts> {
	const registered = history.registrations.filter((row) => row.status === "registered");
	const base = {
		lateArrivals: registered.filter((row) => row.attendanceStatus === "late").length,
		noShowUsers: registered
			.filter((row) => row.attendanceStatus === "no_show")
			.map((row) => row.userId),
	};
	const hasRegistrationLog = event.registrationOpens >= REGISTRATION_LOG_START;
	const hasReminderLog = event.eventStart >= REMINDER_LOG_START;
	if (!hasRegistrationLog) return base;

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
		attended: hasShownUp(row.attendanceStatus),
		seat: getFinalSeat(entriesByUser.get(row.userId) ?? []),
	}));
	const { lead, gotSeat } = tallySeats(event.eventStart, seats);
	const offers = [
		history.entries.filter((entry) => entry.change === "accepted").length,
		history.entries.filter((entry) => entry.change === "expired").length,
		history.entries.filter(
			(entry) => entry.change === "unregistered" && entry.fromStatus === "pending",
		).length,
	];
	if (!hasReminderLog)
		return { ...base, leadTimeBuckets: lead, seatPathBuckets: gotSeat, offerOutcomes: offers };

	const earlyHolderIds = new Set(
		replayRegistrations(history, event.eventStart - 2 * DAY_MS)
			.filter((row) => row.status === "registered")
			.map((row) => row.userId as string),
	);
	const sent = await hasSentTwoDayReminder(ctx, event);
	return {
		...base,
		leadTimeBuckets: lead,
		seatPathBuckets: gotSeat,
		offerOutcomes: offers,
		reminderTally: tallyReminder(
			sent ? 0 : 1,
			earlyHolderIds,
			new Map(registered.map((row) => [row.userId as string, hasShownUp(row.attendanceStatus)])),
		),
	};
}
