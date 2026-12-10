import { DAY_MS } from "../time";

export const LEAD_LABELS = [
	"Under 2 dager",
	"2 til 6 dager",
	"1 til 2 uker",
	"Over 2 uker",
	"Ukjent tidspunkt",
] as const;
export const GOT_SEAT_LABELS = [
	"Meldte seg på og fikk plass",
	"Fikk plass fra ventelisten mer enn 2 døgn før",
	"Fikk plass fra ventelisten siste 2 døgn",
] as const;
export const REMINDER_LABELS = [
	"Påminnelse sendt",
	"Ingen påminnelse sendt",
	"Ukjent om påminnelsen ble sendt",
] as const;

const UNKNOWN_LEAD = LEAD_LABELS.length - 1;

export type SeatEntry = {
	at: number;
	change:
		| "registered"
		| "waitlisted"
		| "offered"
		| "accepted"
		| "expired"
		| "unregistered"
		| "cleared";
	logged: boolean;
};

export type FinalSeat = { at: number; viaWaitlist: boolean } | null;

export function finalSeatOf(entries: readonly SeatEntry[]): FinalSeat {
	let seat: FinalSeat = null;
	for (const entry of [...entries].sort((a, b) => a.at - b.at)) {
		if (!entry.logged) return null;
		if (entry.change === "registered") seat = { at: entry.at, viaWaitlist: false };
		else if (entry.change === "accepted") seat = { at: entry.at, viaWaitlist: true };
		else seat = null;
	}
	return seat;
}

export type Seat = { attended: boolean; seat: FinalSeat };

export function leadBucketOf(eventStart: number, seat: FinalSeat) {
	if (!seat) return UNKNOWN_LEAD;
	const lead = eventStart - seat.at;
	if (lead < 2 * DAY_MS) return 0;
	if (lead < 7 * DAY_MS) return 1;
	if (lead < 14 * DAY_MS) return 2;
	return 3;
}

export function gotSeatBucketOf(eventStart: number, seat: FinalSeat) {
	if (!seat) return null;
	if (!seat.viaWaitlist) return 0;
	return eventStart - seat.at > 2 * DAY_MS ? 1 : 2;
}

export function tallySeats(eventStart: number, seats: readonly Seat[]) {
	const lead = new Array<number>(LEAD_LABELS.length * 2).fill(0);
	const gotSeat = new Array<number>(GOT_SEAT_LABELS.length * 2).fill(0);
	for (const { attended, seat } of seats) {
		const leadBucket = leadBucketOf(eventStart, seat);
		lead[leadBucket * 2] = (lead[leadBucket * 2] ?? 0) + 1;
		if (attended) lead[leadBucket * 2 + 1] = (lead[leadBucket * 2 + 1] ?? 0) + 1;
		const gotBucket = gotSeatBucketOf(eventStart, seat);
		if (gotBucket === null) continue;
		gotSeat[gotBucket * 2] = (gotSeat[gotBucket * 2] ?? 0) + 1;
		if (attended) gotSeat[gotBucket * 2 + 1] = (gotSeat[gotBucket * 2 + 1] ?? 0) + 1;
	}
	return { lead, gotSeat };
}

export type ReminderFacts = { group: number; held: number; kept: number; attended: number };

export function reminderGroupOf({
	sent,
	trackedSince,
	eventStart,
}: {
	sent: boolean;
	trackedSince: number | null;
	eventStart: number;
}) {
	if (sent) return 0;
	return trackedSince !== null && eventStart >= trackedSince ? 1 : 2;
}

export function tallyReminder(
	group: number,
	heldTwoDaysBefore: ReadonlySet<string>,
	finalSeats: ReadonlyMap<string, boolean>,
): ReminderFacts {
	let kept = 0;
	let attended = 0;
	for (const userId of heldTwoDaysBefore) {
		const result = finalSeats.get(userId);
		if (result === undefined) continue;
		kept += 1;
		if (result) attended += 1;
	}
	return { group, held: heldTwoDaysBefore.size, kept, attended };
}
