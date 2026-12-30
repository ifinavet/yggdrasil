import {
	ADMISSION_SCHEDULING_DEFAULTS,
	MIN_INTERVIEW_NOTICE_MS,
} from "@workspace/shared/admissions";
import { convertOsloDateTime } from "@workspace/shared/time";
import { expect, it } from "vitest";
import { findPeakInterviewTime } from "./availability-demand";

const day = "2026-12-28";
const parseDayTime = (time: string) => convertOsloDateTime(day, time);
const settings = {
	...ADMISSION_SCHEDULING_DEFAULTS,
	additionalRooms: ["Alpha"],
	timezone: "Europe/Oslo",
	interviewStartAt: parseDayTime("00:00"),
	interviewEndAt: parseDayTime("23:59"),
	breaks: [],
};
const now = parseDayTime("09:00") - MIN_INTERVIEW_NOTICE_MS;
const first = { interviewStatus: null, availability: [{ day, start: 540, end: 600 }] };
const second = { interviewStatus: null, availability: [{ day, start: 560, end: 575 }] };

it("counts each person once across parallel rooms and excludes breaks between interviews from applicant time", () => {
	expect(
		findPeakInterviewTime(
			settings,
			[
				first,
				second,
				{ ...first, interviewStatus: "cancelled" },
				{ availability: [], interviewStatus: null },
			],
			now,
		),
	).toEqual({ startAt: parseDayTime("09:20"), candidates: [first, second] });
});

it("chooses the earliest tie within the scheduling window, keeping the full notice period", () => {
	expect(findPeakInterviewTime(settings, [first], now)?.startAt).toBe(parseDayTime("09:00"));
	expect(findPeakInterviewTime(settings, [first], now + 1)?.startAt).toBe(parseDayTime("09:01"));
	const clipped = {
		...settings,
		interviewStartAt: parseDayTime("09:15"),
		interviewEndAt: parseDayTime("09:34"),
	};
	expect(findPeakInterviewTime(clipped, [first], now)?.startAt).toBe(parseDayTime("09:15"));
	expect(
		findPeakInterviewTime({ ...clipped, interviewEndAt: parseDayTime("09:29") }, [first], now),
	).toBeUndefined();
	expect(
		findPeakInterviewTime(
			{
				...settings,
				interviewStartAt: parseDayTime("09:15"),
				interviewEndAt: parseDayTime("09:34"),
			},
			[second],
			now,
		),
	).toBeUndefined();
});

it("skips lunch, configured pauses, cancellations and times without a full match", () => {
	const lunch = { ...first, availability: [{ day, start: 720, end: 750 }] };
	const short = { ...second, availability: [{ day, start: 540, end: 554 }] };
	const cancelled = { ...first, interviewStatus: "cancelled" as const };
	expect(
		findPeakInterviewTime(
			{ ...settings, breaks: [{ day, start: 560, end: 580 }] },
			[lunch, short, second, cancelled],
			now,
		),
	).toBeUndefined();
	expect(findPeakInterviewTime(settings, [first], parseDayTime("09:00"))).toBeUndefined();
});

it("finds a shared manual time even between automatic start times", () => {
	const short = { ...first, availability: [{ day, start: 555, end: 570 }] };
	expect(findPeakInterviewTime(settings, [first, short], now)).toEqual({
		startAt: parseDayTime("09:15"),
		candidates: [first, short],
	});
});
it("finds a full interview directly after a blocked time or the notice cutoff", () => {
	const available = { ...first, availability: [{ day, start: 540, end: 565 }] };
	expect(
		findPeakInterviewTime(
			{ ...settings, breaks: [{ day, start: 540, end: 550 }] },
			[available],
			now,
		)?.startAt,
	).toBe(parseDayTime("09:10"));
	expect(
		findPeakInterviewTime(settings, [available], parseDayTime("09:10") - MIN_INTERVIEW_NOTICE_MS)
			?.startAt,
	).toBe(parseDayTime("09:10"));
});

it("mostRequestedTime: tied manual and regular starts", () => {
	const later = { ...first, availability: [{ day, start: 555, end: 600 }] };
	expect(findPeakInterviewTime(settings, [later, first], now)).toEqual({
		startAt: parseDayTime("09:15"),
		candidates: [later, first],
	});
});

it("mostRequestedTime: weekend interview", () => {
	const saturday = "2026-12-26";
	const startAt = convertOsloDateTime(saturday, "09:00");
	const period = {
		...settings,
		interviewStartAt: startAt,
		interviewEndAt: convertOsloDateTime(saturday, "15:00"),
	};
	const candidate = {
		interviewStatus: null,
		availability: [{ day: saturday, start: 540, end: 600 }],
	};
	expect(findPeakInterviewTime(period, [candidate], startAt - MIN_INTERVIEW_NOTICE_MS)).toEqual({
		startAt,
		candidates: [candidate],
	});
});
