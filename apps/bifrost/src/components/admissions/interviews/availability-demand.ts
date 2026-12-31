import {
	calculateInterviewStart,
	MIN_INTERVIEW_NOTICE_MS,
	makeSchedulingSlots,
	type SchedulingSettings,
} from "@workspace/shared/admissions";
import {
	convertLocalDateTime,
	formatClockTime,
	getLocalDateMinute,
	isIntervalCovered,
	listCalendarDays,
	MINUTE_MS,
} from "@workspace/shared/time";
import type { Candidate, Settings } from "../model";

type Period = SchedulingSettings &
	Pick<Settings, "interviewStartAt" | "interviewEndAt" | "timezone">;
type Applicant = Pick<Candidate, "availability" | "interviewStatus">;

function collectRequestedStarts(
	period: Period,
	day: string,
	firstMinute: number,
	starts: number[],
) {
	const regularStarts = makeSchedulingSlots({ ...period, additionalRooms: [] }, [day])
		.map((slot) => slot.start)
		.filter((start) => start >= firstMinute);
	const result = new Set(regularStarts);
	for (const start of new Set(starts)) {
		const extraStart = calculateInterviewStart(period, day, Math.max(firstMinute, start));
		if (extraStart !== undefined) result.add(extraStart);
	}
	return [...result].sort((a, b) => a - b);
}

export function findPeakInterviewTime<T extends Applicant>(
	period: Period,
	candidates: readonly T[],
	now: number,
) {
	const waiting = candidates.filter(
		(candidate) => candidate.interviewStatus === null && candidate.availability.length,
	);
	if (!waiting.length) return;
	const earliest = Math.max(now + MIN_INTERVIEW_NOTICE_MS, period.interviewStartAt);
	let busiest: { startAt: number; candidates: T[] } | undefined;
	const firstDay = getLocalDateMinute(period.interviewStartAt, period.timezone).day;
	const lastDay = getLocalDateMinute(period.interviewEndAt, period.timezone).day;
	for (const day of listCalendarDays(firstDay, lastDay, period.timezone)) {
		const midnight = convertLocalDateTime(day, "00:00", period.timezone);
		const firstMinute = Math.ceil((earliest - midnight) / MINUTE_MS);
		const entries = waiting
			.map((candidate) => ({
				candidate,
				hours: candidate.availability.filter((window) => window.day === day),
			}))
			.filter((row) => row.hours.length);
		if (entries.length <= (busiest?.candidates.length ?? 0)) continue;
		const starts = entries.flatMap((row) => row.hours.map((window) => window.start));
		for (const start of collectRequestedStarts(period, day, firstMinute, starts)) {
			const end = start + period.duration;
			if (midnight + end * MINUTE_MS > period.interviewEndAt) continue;
			const available = entries.filter((row) => isIntervalCovered(row.hours, { start, end }));
			if (available.length > (busiest?.candidates.length ?? 0))
				busiest = {
					startAt: convertLocalDateTime(day, formatClockTime(start), period.timezone),
					candidates: available.map((row) => row.candidate),
				};
			if (available.length === entries.length) break;
		}
	}
	return busiest;
}
