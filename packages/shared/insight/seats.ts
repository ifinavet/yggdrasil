import { DAY_MS } from "../time";

export const LEAD_LABELS = [
	"Siste 2 dager",
	"2 til 6 dager før",
	"1 til 2 uker før",
	"Mer enn 2 uker før",
	"Vet ikke når",
] as const;
export const SEAT_ACQUISITION_LABELS = [
	"Fikk plass med en gang",
	"Fra ventelisten, mer enn 2 dager før",
	"Fra ventelisten, siste 2 dager",
] as const;
export const REMINDER_LABELS = ["Fikk påminnelse", "Fikk ikke påminnelse"] as const;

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

export function getFinalSeat(entries: readonly SeatEntry[]): FinalSeat {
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

export function getLeadBucket(eventStart: number, seat: FinalSeat) {
	if (!seat) return UNKNOWN_LEAD;
	const leadTime = eventStart - seat.at;
	if (leadTime < 2 * DAY_MS) return 0;
	if (leadTime < 7 * DAY_MS) return 1;
	if (leadTime < 14 * DAY_MS) return 2;
	return 3;
}

export function getAcquisitionBucket(eventStart: number, seat: FinalSeat) {
	if (!seat) return null;
	if (!seat.viaWaitlist) return 0;
	return eventStart - seat.at > 2 * DAY_MS ? 1 : 2;
}

export function tallySeats(eventStart: number, seats: readonly Seat[]) {
	const leadCounts = new Array<number>(LEAD_LABELS.length * 2).fill(0);
	const acquisitionCounts = new Array<number>(SEAT_ACQUISITION_LABELS.length * 2).fill(0);
	for (const { attended, seat } of seats) {
		const leadBucket = getLeadBucket(eventStart, seat);
		leadCounts[leadBucket * 2] = (leadCounts[leadBucket * 2] ?? 0) + 1;
		if (attended) leadCounts[leadBucket * 2 + 1] = (leadCounts[leadBucket * 2 + 1] ?? 0) + 1;
		const acquisitionBucket = getAcquisitionBucket(eventStart, seat);
		if (acquisitionBucket === null) continue;
		acquisitionCounts[acquisitionBucket * 2] = (acquisitionCounts[acquisitionBucket * 2] ?? 0) + 1;
		if (attended)
			acquisitionCounts[acquisitionBucket * 2 + 1] =
				(acquisitionCounts[acquisitionBucket * 2 + 1] ?? 0) + 1;
	}
	return { lead: leadCounts, gotSeat: acquisitionCounts };
}

export type ReminderCounts = { group: number; held: number; kept: number; attended: number };

export function tallyReminder(
	group: number,
	earlyHolderIds: ReadonlySet<string>,
	attendanceByUser: ReadonlyMap<string, boolean>,
): ReminderCounts {
	let keptCount = 0;
	let attended = 0;
	for (const userId of earlyHolderIds) {
		const result = attendanceByUser.get(userId);
		if (result === undefined) continue;
		keptCount += 1;
		if (result) attended += 1;
	}
	return { group, held: earlyHolderIds.size, kept: keptCount, attended };
}
