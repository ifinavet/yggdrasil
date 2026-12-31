import { getLocalDateMinute, isOverlapping, isWindowCovered, listWeekdays } from "../time";
import type { AvailabilityWindow } from "./availability";

export const LUNCH_START_MINUTE = 12 * 60;
export const LUNCH_END_MINUTE = 12 * 60 + 30;
export const MIN_INTERVIEW_NOTICE_MS = 48 * 60 * 60 * 1000;
export const ADMISSION_SCHEDULING_DEFAULTS = {
	duration: 15,
	buffer: 5,
	breakEvery: 3,
	breakMinutes: 15,
	lunch: true,
	room: "Beta",
	dayStart: 9 * 60,
	dayEnd: 16 * 60,
} as const;

export const ADMISSION_PERIOD_TIMES = {
	applicationOpens: "09:00",
	applicationCloses: "23:59",
	interviewDayStarts: "00:00",
	interviewDayEnds: "23:59",
} as const;

export function isDuringLunch(window: AvailabilityWindow) {
	return window.start < LUNCH_END_MINUTE && window.end > LUNCH_START_MINUTE;
}

export type SchedulingSettings = Readonly<{
	duration: number;
	buffer: number;
	breakEvery: number;
	breakMinutes: number;
	lunch: boolean;
	room: string;
	additionalRooms?: readonly string[];
	dayStart: number;
	dayEnd: number;
	breaks: readonly AvailabilityWindow[];
}>;
export type SchedulingSlot = AvailabilityWindow &
	Readonly<{ id: string; room: string; interviewEnd?: number }>;
export type SchedulingInterviewer = Readonly<{
	id: string;
	busy: readonly AvailabilityWindow[] | null;
}>;
export type SchedulingCandidate = Readonly<{
	id: string;
	availability: readonly AvailabilityWindow[];
}>;
export type SchedulingAssignment = Readonly<{
	candidateId: string;
	slotId: string;
	interviewers: readonly string[];
}>;

function getLocalDay(timestamp: number, timeZone: string) {
	return getLocalDateMinute(timestamp, timeZone).day;
}

export function makeSchedulingDays(startAt: number, endAt: number, timeZone: string) {
	return listWeekdays(getLocalDay(startAt, timeZone), getLocalDay(endAt, timeZone), timeZone);
}

function buildRoomSlots(rooms: readonly string[], window: AvailabilityWindow, duration: number) {
	const time = `${window.day}/${window.start}`;
	return rooms.map((room, index) => ({
		...window,
		id: index ? `${time}/${index}` : time,
		room,
		interviewEnd: window.start + duration,
	}));
}

export function calculateInterviewStart(
	settings: SchedulingSettings,
	day: string,
	earliest: number,
) {
	let start = Math.max(settings.dayStart, earliest);
	while (start + settings.duration + settings.buffer <= settings.dayEnd) {
		const window = { day, start, end: start + settings.duration + settings.buffer };
		const breakWindow = settings.breaks.find((entry) => isOverlapping(entry, window));
		if (breakWindow) start = breakWindow.end;
		else if (settings.lunch && isDuringLunch(window)) start = LUNCH_END_MINUTE;
		else return start;
	}
}

export function makeSchedulingSlots(settings: SchedulingSettings, days: readonly string[]) {
	const slots: SchedulingSlot[] = [];
	const rooms = [settings.room, ...(settings.additionalRooms ?? [])];
	for (const day of days) {
		let earliest = settings.dayStart;
		let consecutive = 0;
		while (true) {
			const start = calculateInterviewStart(settings, day, earliest);
			if (start === undefined) break;
			if (start !== earliest) consecutive = 0;
			const end = start + settings.duration + settings.buffer;
			slots.push(...buildRoomSlots(rooms, { day, start, end }, settings.duration));
			earliest = end;
			consecutive++;
			if (consecutive === settings.breakEvery) {
				earliest += settings.breakMinutes;
				consecutive = 0;
			}
		}
	}
	return slots;
}

export function isInterviewerAvailable(person: SchedulingInterviewer, slot: AvailabilityWindow) {
	return person.busy !== null && !person.busy.some((busy) => isOverlapping(busy, slot));
}

function buildCandidateWindow(slot: SchedulingSlot) {
	return { day: slot.day, start: slot.start, end: slot.interviewEnd ?? slot.end };
}

export function matchInterviews(
	candidates: readonly SchedulingCandidate[],
	slots: readonly SchedulingSlot[],
	team: readonly SchedulingInterviewer[],
): SchedulingAssignment[] {
	const assignments: SchedulingAssignment[] = [];
	const loads = new Map<string, number>();
	const bookedSlotIds = new Set<string>();
	const dayLoads = new Map<string, number>();
	const panels = new Map<string, Set<string>>();
	const staffed = slots
		.map((slot) => ({
			slot,
			people: team.filter((person) => isInterviewerAvailable(person, slot)),
		}))
		.filter((entry) => entry.people.length >= 2);
	const sorted = candidates
		.map((candidate) => ({
			candidate,
			options: staffed.filter(({ slot }) =>
				isWindowCovered(candidate.availability, buildCandidateWindow(slot)),
			),
		}))
		.sort(
			(a, b) => a.options.length - b.options.length || a.candidate.id.localeCompare(b.candidate.id),
		);
	for (const { candidate, options } of sorted) {
		const ordered = options
			.filter(({ slot }) => !bookedSlotIds.has(slot.id))
			.sort(
				({ slot: a }, { slot: b }) =>
					(dayLoads.get(a.day) ?? 0) - (dayLoads.get(b.day) ?? 0) || a.start - b.start,
			);
		for (const { slot, people } of ordered) {
			const time = `${slot.day}/${slot.start}`;
			const assigned = panels.get(time) ?? new Set<string>();
			const pair = people
				.filter((person) => !assigned.has(person.id))
				.sort((a, b) => (loads.get(a.id) ?? 0) - (loads.get(b.id) ?? 0) || a.id.localeCompare(b.id))
				.slice(0, 2);
			if (pair.length < 2) continue;
			bookedSlotIds.add(slot.id);
			dayLoads.set(slot.day, (dayLoads.get(slot.day) ?? 0) + 1);
			for (const person of pair) {
				assigned.add(person.id);
				loads.set(person.id, (loads.get(person.id) ?? 0) + 1);
			}
			panels.set(time, assigned);
			assignments.push({
				candidateId: candidate.id,
				slotId: slot.id,
				interviewers: pair.map(({ id }) => id),
			});
			break;
		}
	}
	return assignments;
}

const MAX_SLOT_SUGGESTIONS = 5;

export type SlotSuggestion<Slot extends SchedulingSlot> = Readonly<{
	slot: Slot;
	interviewers: readonly string[];
	withinAvailability: boolean;
}>;

function countUnavailableMinutes(
	availability: readonly AvailabilityWindow[],
	slot: AvailabilityWindow,
) {
	if (isWindowCovered(availability, slot)) return 0;
	const sameDayWindows = availability.filter((window) => window.day === slot.day);
	if (!sameDayWindows.length) return Number.POSITIVE_INFINITY;
	return Math.min(
		...sameDayWindows.map(
			(window) => Math.max(0, window.start - slot.start) + Math.max(0, slot.end - window.end),
		),
	);
}

export function suggestSlots<Slot extends SchedulingSlot>(
	candidate: SchedulingCandidate,
	slots: readonly Slot[],
	team: readonly SchedulingInterviewer[],
	bookedWindows: readonly AvailabilityWindow[],
): SlotSuggestion<Slot>[] {
	const times = new Set<string>();
	return slots
		.filter((slot) => {
			const time = `${slot.day}/${slot.start}`;
			if (times.has(time) || bookedWindows.some((window) => isOverlapping(window, slot)))
				return false;
			times.add(time);
			return true;
		})
		.map((slot) => ({
			slot,
			interviewers: team
				.filter((person) => isInterviewerAvailable(person, slot))
				.map(({ id }) => id)
				.slice(0, 2),
			distance: countUnavailableMinutes(candidate.availability, buildCandidateWindow(slot)),
		}))
		.filter(({ interviewers }) => interviewers.length >= 2)
		.sort((a, b) => a.distance - b.distance || a.slot.id.localeCompare(b.slot.id))
		.slice(0, MAX_SLOT_SUGGESTIONS)
		.map(({ slot, interviewers, distance }) => ({
			slot,
			interviewers,
			withinAvailability: distance === 0,
		}));
}

export function buildRoomKey(room: string) {
	return room.trim().replace(/\s+/g, " ").normalize("NFC").toLocaleLowerCase("nb");
}

export function isAwaitingInterview(application: { decision: string; offerStatus: string }) {
	return (
		application.offerStatus === "none" &&
		(application.decision === "pending" || application.decision === "shortlist")
	);
}
