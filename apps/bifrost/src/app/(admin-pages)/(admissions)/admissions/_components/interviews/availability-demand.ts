import {
	MIN_INTERVIEW_NOTICE_MS,
	makeSchedulingSlots,
	nextInterviewStart,
	type SchedulingSettings,
} from "@workspace/shared/admissions";
import {
	calendarDaysBetween,
	coversInterval,
	localDateAndMinute,
	localDateTimeToEpoch,
	MINUTE_MS,
	minutesToClock,
} from "@workspace/shared/time";
import type { Candidate, Settings } from "../model";

type Period = SchedulingSettings &
	Pick<Settings, "interviewStartAt" | "interviewEndAt" | "timezone">;
type Applicant = Pick<Candidate, "availability" | "interviewStatus">;

function requestedStarts(period: Period, day: string, firstMinute: number, starts: number[]) {
	const regular = makeSchedulingSlots({ ...period, additionalRooms: [] }, [day])
		.map((slot) => slot.start)
		.filter((start) => start >= firstMinute);
	const result = new Set(regular);
	for (const start of new Set(starts)) {
		const extra = nextInterviewStart(period, day, Math.max(firstMinute, start));
		if (extra !== undefined) result.add(extra);
	}
	return [...result].sort((a, b) => a - b);
}

export function mostRequestedTime<T extends Applicant>(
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
	const firstDay = localDateAndMinute(period.interviewStartAt, period.timezone).day;
	const lastDay = localDateAndMinute(period.interviewEndAt, period.timezone).day;
	for (const day of calendarDaysBetween(firstDay, lastDay, period.timezone)) {
		const midnight = localDateTimeToEpoch(day, "00:00", period.timezone);
		const firstMinute = Math.ceil((earliest - midnight) / MINUTE_MS);
		const entries = waiting
			.map((candidate) => ({
				candidate,
				hours: candidate.availability.filter((window) => window.day === day),
			}))
			.filter((row) => row.hours.length);
		if (entries.length <= (busiest?.candidates.length ?? 0)) continue;
		const starts = entries.flatMap((row) => row.hours.map((window) => window.start));
		for (const start of requestedStarts(period, day, firstMinute, starts)) {
			const end = start + period.duration;
			if (midnight + end * MINUTE_MS > period.interviewEndAt) continue;
			const available = entries.filter((row) => coversInterval(row.hours, { start, end }));
			if (available.length > (busiest?.candidates.length ?? 0))
				busiest = {
					startAt: localDateTimeToEpoch(day, minutesToClock(start), period.timezone),
					candidates: available.map((row) => row.candidate),
				};
			if (available.length === entries.length) break;
		}
	}
	return busiest;
}
