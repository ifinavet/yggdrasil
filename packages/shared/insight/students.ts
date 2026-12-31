import { FIRST_CLASSIFIED_START } from "./semesters";

export type AttendanceEvent = { start: number; registrants: string[]; noShowUsers: string[] };

export function countRepeatNoShows(events: readonly AttendanceEvent[]) {
	const earlier = new Map<string, number>();
	let noShows = 0;
	let repeats = 0;
	let seats = 0;
	for (const event of [...events].sort((a, b) => a.start - b.start)) {
		seats += event.registrants.length;
		for (const userId of event.noShowUsers) {
			noShows += 1;
			if ((earlier.get(userId) ?? 0) > 0) repeats += 1;
			earlier.set(userId, (earlier.get(userId) ?? 0) + 1);
		}
	}
	const repeaters = new Set(
		[...earlier].filter(([, count]) => count > 1).map(([userId]) => userId),
	);
	const repeaterSeats = events.reduce(
		(total, event) => total + event.registrants.filter((userId) => repeaters.has(userId)).length,
		0,
	);
	return { noShows, repeats, seats, repeaterSeats };
}

export function countStudents(registrantLists: readonly (readonly string[])[]) {
	const counts = new Map<string, number>();
	for (const list of registrantLists) {
		for (const userId of new Set(list)) counts.set(userId, (counts.get(userId) ?? 0) + 1);
	}
	const students = counts.size;
	const repeaters = [...counts.values()].filter((count) => count > 1).length;
	return { students, repeaters, events: registrantLists.length };
}

export type Offer = { date: string; priceOre: number };

export function calculateOfferValueRange(offers: readonly Offer[]) {
	const datePrices = new Map<string, number[]>();
	for (const offer of offers)
		datePrices.set(offer.date, [...(datePrices.get(offer.date) ?? []), offer.priceOre]);
	let low = 0;
	let high = 0;
	const competingDates: string[] = [];
	for (const [date, prices] of datePrices) {
		low += Math.min(...prices);
		high += Math.max(...prices);
		if (prices.length > 1) competingDates.push(date);
	}
	competingDates.sort((a, b) => a.localeCompare(b));
	return { low, high, competingDates };
}

export type RegistrantEvent = { id: string; start: number; registrants: readonly string[] };

export function collectFirstTimers(events: readonly RegistrantEvent[]) {
	const seenUserIds = new Set<string>();
	const firstTimers = new Map<string, Set<string>>();
	for (const event of [...events].sort((a, b) => a.start - b.start)) {
		const isClassified = event.start >= FIRST_CLASSIFIED_START;
		const first = new Set<string>();
		for (const userId of event.registrants) {
			if (!seenUserIds.has(userId) && isClassified) first.add(userId);
			seenUserIds.add(userId);
		}
		if (isClassified) firstTimers.set(event.id, first);
	}
	return firstTimers;
}
