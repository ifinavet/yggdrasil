import { closeCounts } from "@workspace/shared/admissions";
import { describe, expect, it, vi } from "vitest";
import {
	decisionDelivery,
	decisionLocked,
	firstSelectableDays,
	publicationLabel,
	watchInterviewStarts,
} from "./model";

const today = new Date(Date.UTC(2026, 9, 13, 22, 30));

describe("firstSelectableDays", () => {
	it("starts every date at today in Oslo when nothing is chosen", () => {
		const days = firstSelectableDays(
			{ applicationStart: "", applicationEnd: "", interviewStart: "" },
			today,
		);
		const midnight = new Date(2026, 9, 14);
		expect(days).toEqual({
			applicationStart: midnight,
			applicationEnd: midnight,
			interviewStart: midnight,
			interviewEnd: midnight,
		});
	});

	it("keeps each date on or after the one before and interviews after the deadline", () => {
		const days = firstSelectableDays(
			{
				applicationStart: "2026-10-20",
				applicationEnd: "2026-11-01",
				interviewStart: "2026-11-04",
			},
			today,
		);
		expect(days.applicationEnd).toEqual(new Date(2026, 9, 20));
		expect(days.interviewStart).toEqual(new Date(2026, 10, 2));
		expect(days.interviewEnd).toEqual(new Date(2026, 10, 4));
	});
});

it("locks sent rejections and queued decisions while allowing expired offers to be revised", () => {
	expect(decisionLocked({ offerStatus: "none", decisionSentAt: 1 })).toBe(true);
	expect(decisionLocked({ offerStatus: "none", decisionQueuedAt: 1 })).toBe(true);
	expect(decisionLocked({ offerStatus: "expired", decisionSentAt: 1 })).toBe(false);
});

it("refreshes the close warning at each interview start and stops when dismissed", () => {
	vi.useFakeTimers();
	try {
		vi.setSystemTime(1000);
		const interviews = [{ startAt: 3000 }, { startAt: 2000 }, { startAt: 1000 }];
		const displayed: number[] = [];
		const stop = watchInterviewStarts(interviews, () =>
			displayed.push(closeCounts([], interviews, Date.now()).futureInterviews),
		);
		vi.advanceTimersByTime(999);
		expect(displayed).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(displayed).toEqual([1]);
		stop();
		vi.advanceTimersByTime(1000);
		expect(displayed).toEqual([1]);
	} finally {
		vi.useRealTimers();
	}
});

it("distinguishes draft, pending and failed publication at the current revision", () => {
	const interview = { _id: "i", revision: 2 };
	const job = { kind: "publish", interviewId: "i", revision: 2, state: "inProgress" };
	expect(publicationLabel(interview, [])).toBe("Utkast");
	expect(publicationLabel(interview, [job])).toBe("Sender invitasjon");
	expect(publicationLabel(interview, [{ ...job, state: "failed" }])).toBe("Utsending feilet");
	expect(publicationLabel(interview, [{ ...job, revision: 1 }])).toBe("Utkast");
	expect(publicationLabel({ ...interview, publishedAt: 1 }, [])).toBe("Publisert");
});

it("shows failed decision delivery only until its retry starts", () => {
	const row = { _id: "a", decisionRevision: 2, decisionQueuedAt: 1 };
	const job = { kind: "send_decision", applicationId: "a", revision: 2, state: "failed" };
	expect(decisionDelivery(row, [job])).toBe("failed");
	expect(decisionDelivery(row, [{ ...job, state: "inProgress" }])).toBe("queued");
	expect(decisionDelivery(row, [{ ...job, revision: 1 }])).toBe("queued");
	expect(decisionDelivery({ ...row, decisionQueuedAt: undefined }, [])).toBe("draft");
});
