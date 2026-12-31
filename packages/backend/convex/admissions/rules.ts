import { buildRoomKey, isDuringLunch, MIN_INTERVIEW_NOTICE_MS } from "@workspace/shared/admissions";
import {
	buildLocalWindow,
	DAY_MS,
	isOverlapping,
	isWindowCovered,
	MINUTE_MS,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";

export const MAX_APPLICATIONS = 200;
export const MAX_INTERVIEWERS = 30;
export const MAX_ROUNDS = 20;
export const RETENTION_DAYS = 60;

export function findDueBoardReminder(period: Doc<"admissionPeriods">, now: number) {
	if (
		period.deletedAt !== undefined ||
		period.status === "closing" ||
		now <= period.applicationEndAt ||
		now >= period.retentionAt
	)
		return;
	if (period.retentionAt - now <= DAY_MS) return "retention";
	if (now - period.applicationEndAt <= DAY_MS) return "deadline";
}

export function isAcceptingApplications(period: Doc<"admissionPeriods">, now: number) {
	return (
		(period.status === "open" || period.status === "published") &&
		period.applicationStartAt <= now &&
		now <= period.applicationEndAt
	);
}

export function calculateRetentionTime(interviewEndAt: number) {
	return interviewEndAt + RETENTION_DAYS * DAY_MS;
}

export type PeriodWindowInput = Pick<
	Doc<"admissionPeriods">,
	"applicationStartAt" | "applicationEndAt" | "interviewStartAt" | "interviewEndAt"
>;

export function validatePeriodWindow(input: PeriodWindowInput, now = Date.now()) {
	if (
		![
			input.applicationStartAt,
			input.applicationEndAt,
			input.interviewStartAt,
			input.interviewEndAt,
		].every(Number.isFinite)
	)
		throw new ConvexError("Datoene må være gyldige tidspunkter.");
	if (
		input.applicationStartAt >= input.applicationEndAt ||
		input.interviewStartAt >= input.interviewEndAt
	) {
		throw new ConvexError("Datoene må stå i riktig rekkefølge.");
	}
	if (
		input.applicationEndAt - input.applicationStartAt > 14 * DAY_MS ||
		input.interviewEndAt - input.interviewStartAt > 14 * DAY_MS
	) {
		throw new ConvexError("Opptaksperioder kan ikke vare mer enn 14 dager.");
	}
	if (
		input.applicationEndAt > input.interviewStartAt ||
		calculateRetentionTime(input.interviewEndAt) <= now
	) {
		throw new ConvexError(
			"Søknadsfrist, intervjutid og slettefrist overlapper eller står i feil rekkefølge.",
		);
	}
}

export function validateSettings(settings: {
	duration: number;
	buffer: number;
	breakEvery: number;
	breakMinutes: number;
	room: string;
	additionalRooms?: string[];
	dayStart: number;
	dayEnd: number;
}) {
	const bounds = [
		[settings.duration, 5, 120, "Intervjuer må vare fra 5 til 120 minutter."],
		[settings.buffer, 0, 60, "Pausen mellom intervjuer må være fra 0 til 60 minutter."],
		[settings.breakEvery, 1, 12, "Antall intervjuer mellom pauser må være fra 1 til 12."],
		[settings.breakMinutes, 0, 60, "Pauselengden må være fra 0 til 60 minutter."],
	] as const;
	for (const [value, min, max, message] of bounds)
		if (!Number.isInteger(value) || value < min || value > max) throw new ConvexError(message);
	if (
		!Number.isInteger(settings.dayStart) ||
		!Number.isInteger(settings.dayEnd) ||
		settings.dayStart < 0 ||
		settings.dayEnd > 1440 ||
		settings.dayStart >= settings.dayEnd
	) {
		throw new ConvexError("Arbeidsdagen må ha gyldig start- og sluttid.");
	}
	if (settings.dayStart + settings.duration + settings.buffer > settings.dayEnd) {
		throw new ConvexError("Arbeidsdagen må romme intervjuet og pausen mellom intervjuer.");
	}
	const rooms = [settings.room, ...(settings.additionalRooms ?? [])];
	if (
		rooms.length > MAX_INTERVIEWERS / 2 ||
		new Set(rooms.map((room) => buildRoomKey(room))).size !== rooms.length
	)
		throw new ConvexError(`Velg opptil ${MAX_INTERVIEWERS / 2} ulike rom.`);
	for (const room of rooms) validateRoom(room);
}

export function validateRoom(room: string) {
	if (!room.trim() || room.length > 100) throw new ConvexError("Velg et gyldig intervjuerom.");
}

export function validateInterviewHours(startAt: number, period: Doc<"admissionPeriods">) {
	if (
		startAt < period.interviewStartAt ||
		startAt + period.duration * MINUTE_MS > period.interviewEndAt
	)
		throw new ConvexError("Intervjutiden er utenfor perioden.");
	const window = buildLocalWindow(startAt, period.duration, period.timezone);
	const meeting = { ...window, end: window.start + period.duration + period.buffer };
	if (meeting.start < period.dayStart || meeting.end > period.dayEnd)
		throw new ConvexError("Intervjutiden er utenfor arbeidsdagen.");
	if (period.lunch && isDuringLunch(meeting))
		throw new ConvexError("Intervjutiden kolliderer med lunsjpausen.");
	if (period.breaks.some((pause) => isOverlapping(pause, meeting)))
		throw new ConvexError("Intervjutiden kolliderer med en pause.");
	return window;
}

export function validateInterviewWindow(
	startAt: number,
	period: Doc<"admissionPeriods">,
	application: Doc<"admissionApplications">,
	isManuallyConfirmed = false,
) {
	const window = validateInterviewHours(startAt, period);
	if (
		application.status !== "submitted" ||
		(!isWindowCovered(application.availability, window) && !isManuallyConfirmed)
	)
		throw new ConvexError("Søkeren er ikke tilgjengelig på dette tidspunktet.");
}

export function listInterviewCalendarIds(
	period: Doc<"admissionPeriods">,
	interviewerIds: Id<"users">[],
) {
	return [
		...new Set(
			interviewerIds.flatMap(
				(userId) =>
					period.interviewers.find((selection) => selection.userId === userId)
						?.selectedCalendarIds ?? [],
			),
		),
	].sort((a, b) => a.localeCompare(b));
}

export function isSameInterviewSchedule(
	previous: Pick<
		Doc<"admissionInterviews">,
		"startAt" | "endAt" | "room" | "interviewerIds" | "selectedCalendarIds"
	>,
	desired: typeof previous,
) {
	return (
		previous.startAt === desired.startAt &&
		previous.endAt === desired.endAt &&
		previous.room === desired.room &&
		previous.interviewerIds.length === desired.interviewerIds.length &&
		previous.interviewerIds.every((id) => desired.interviewerIds.includes(id)) &&
		previous.selectedCalendarIds.length === desired.selectedCalendarIds.length &&
		previous.selectedCalendarIds.every((id) => desired.selectedCalendarIds.includes(id))
	);
}

export function assertNoScheduleConflicts(
	scheduled: Pick<Doc<"admissionInterviews">, "startAt" | "endAt" | "room" | "interviewerIds">[],
	buffer: number,
	pinnedCount = 0,
	isRoomsOnly = false,
) {
	const hasConflict = scheduled.some((assignment, index) =>
		scheduled.slice(index + 1).some((other, nextIndex) => {
			const otherIndex = index + 1 + nextIndex;
			if (index < pinnedCount && otherIndex < pinnedCount) return false;
			const hasRoomOverlap =
				other.startAt < assignment.endAt &&
				assignment.startAt < other.endAt &&
				buildRoomKey(other.room) === buildRoomKey(assignment.room);
			const hasPanelOverlap =
				!isRoomsOnly &&
				other.startAt < assignment.endAt + buffer * MINUTE_MS &&
				assignment.startAt < other.endAt + buffer * MINUTE_MS &&
				other.interviewerIds.some((id) => assignment.interviewerIds.includes(id));
			return hasRoomOverlap || hasPanelOverlap;
		}),
	);
	if (hasConflict)
		throw new ConvexError(
			isRoomsOnly
				? "Rommet er allerede i bruk av et annet intervju på samme tid."
				: "Intervjuer eller rom er allerede opptatt i denne tiden.",
		);
}

export function hasReply(application: Doc<"admissionApplications">) {
	return (
		application.decisionQueuedAt !== undefined ||
		application.decisionSentAt !== undefined ||
		application.offerStatus !== "none"
	);
}

export function canWithdraw(application: Doc<"admissionApplications">) {
	return application.status === "submitted" && !hasReply(application);
}

export function requireReconciledInterview(interview: Doc<"admissionInterviews">) {
	if (
		interview.status === "scheduled" &&
		interview.publishedAt === undefined &&
		interview.calendarEventId
	)
		throw new ConvexError("Fullfør publiseringen av kalenderavtalen før du endrer intervjuet.");
}

export function requireInterviewNotice(startAt: number) {
	if (startAt < Date.now() + MIN_INTERVIEW_NOTICE_MS)
		throw new ConvexError("Nye intervjuer må planlegges minst 48 timer fram i tid.");
}
