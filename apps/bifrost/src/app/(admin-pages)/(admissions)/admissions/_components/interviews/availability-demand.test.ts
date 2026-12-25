import {
	ADMISSION_SCHEDULING_DEFAULTS,
	MIN_INTERVIEW_NOTICE_MS,
} from "@workspace/shared/admissions";
import { osloDateTimeToEpoch } from "@workspace/shared/time";
import { expect, it } from "vitest";
import { mostRequestedTime } from "./availability-demand";

const day = "2026-12-28";
const at = (time: string) => osloDateTimeToEpoch(day, time);
const settings = {
	...ADMISSION_SCHEDULING_DEFAULTS,
	additionalRooms: ["Alpha"],
	timezone: "Europe/Oslo",
	interviewStartAt: at("00:00"),
	interviewEndAt: at("23:59"),
	breaks: [],
};
const now = at("09:00") - MIN_INTERVIEW_NOTICE_MS;
const first = { interviewStatus: null, availability: [{ day, start: 540, end: 600 }] };
const second = { interviewStatus: null, availability: [{ day, start: 560, end: 575 }] };

it("counts each person once across parallel rooms and excludes breaks between interviews from applicant time", () => {
	expect(
		mostRequestedTime(
			settings,
			[
				first,
				second,
				{ ...first, interviewStatus: "cancelled" },
				{ availability: [], interviewStatus: null },
			],
			now,
		),
	).toEqual({ startAt: at("09:20"), candidates: [first, second] });
});

it("chooses the earliest tie within the scheduling window, keeping the full notice period", () => {
	expect(mostRequestedTime(settings, [first], now)?.startAt).toBe(at("09:00"));
	expect(mostRequestedTime(settings, [first], now + 1)?.startAt).toBe(at("09:01"));
	const clipped = { ...settings, interviewStartAt: at("09:15"), interviewEndAt: at("09:34") };
	expect(mostRequestedTime(clipped, [first], now)?.startAt).toBe(at("09:15"));
	expect(
		mostRequestedTime({ ...clipped, interviewEndAt: at("09:29") }, [first], now),
	).toBeUndefined();
	expect(
		mostRequestedTime(
			{ ...settings, interviewStartAt: at("09:15"), interviewEndAt: at("09:34") },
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
		mostRequestedTime(
			{ ...settings, breaks: [{ day, start: 560, end: 580 }] },
			[lunch, short, second, cancelled],
			now,
		),
	).toBeUndefined();
	expect(mostRequestedTime(settings, [first], at("09:00"))).toBeUndefined();
});

it("finds a shared manual time even between automatic start times", () => {
	const short = { ...first, availability: [{ day, start: 555, end: 570 }] };
	expect(mostRequestedTime(settings, [first, short], now)).toEqual({
		startAt: at("09:15"),
		candidates: [first, short],
	});
});
it("finds a full interview directly after a blocked time or the notice cutoff", () => {
	const available = { ...first, availability: [{ day, start: 540, end: 565 }] };
	expect(
		mostRequestedTime({ ...settings, breaks: [{ day, start: 540, end: 550 }] }, [available], now)
			?.startAt,
	).toBe(at("09:10"));
	expect(
		mostRequestedTime(settings, [available], at("09:10") - MIN_INTERVIEW_NOTICE_MS)?.startAt,
	).toBe(at("09:10"));
});

it("mostRequestedTime: tied manual and regular starts", () => {
	const later = { ...first, availability: [{ day, start: 555, end: 600 }] };
	expect(mostRequestedTime(settings, [later, first], now)).toEqual({
		startAt: at("09:15"),
		candidates: [later, first],
	});
});

it("mostRequestedTime: weekend interview", () => {
	const saturday = "2026-12-26";
	const startAt = osloDateTimeToEpoch(saturday, "09:00");
	const period = {
		...settings,
		interviewStartAt: startAt,
		interviewEndAt: osloDateTimeToEpoch(saturday, "15:00"),
	};
	const candidate = {
		interviewStatus: null,
		availability: [{ day: saturday, start: 540, end: 600 }],
	};
	expect(mostRequestedTime(period, [candidate], startAt - MIN_INTERVIEW_NOTICE_MS)).toEqual({
		startAt,
		candidates: [candidate],
	});
});
