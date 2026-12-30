import { describe, expect, it } from "vitest";
import type { Id } from "../../_generated/dataModel";
import { buildNewOwnerEventId, buildOwnedEventMap, getInterviewEventId } from "./calendarEvents";

const _id = "interview-id" as Id<"admissionInterviews">;
const periodId = "period-id" as Id<"admissionPeriods">;
const DERIVED_ID = "42f3def0525c8dae93a2c9e26ccccd9675aeef59e2065c4febe2e87124c33692";

describe("interview calendar events", () => {
	it("derives the same event id from the interview every time", async () => {
		expect(await getInterviewEventId({ _id })).toBe(DERIVED_ID);
	});

	it("keeps an event id that is already saved", async () => {
		expect(await getInterviewEventId({ _id, calendarEventId: "saved" })).toBe("saved");
	});

	it("derives a separate event id per revision when the owner changes", async () => {
		expect(await buildNewOwnerEventId({ _id, revision: 2 })).toBe(
			"07dc5553ac35a44f0dd4364e6dfa7be033827cf750c7fd94d156d41b37595809",
		);
		expect(await buildNewOwnerEventId({ _id, revision: 3 })).toBe(
			"e19cfe38d70885f417eece08690120c5d42de87a1deeb4ecfaeaa325ff076ee2",
		);
	});

	it("lists the events the period owns by interview", async () => {
		const secondInterviewId = "other-id" as Id<"admissionInterviews">;
		const events = await buildOwnedEventMap(
			[{ _id }, { _id: secondInterviewId, calendarEventId: "saved" }],
			periodId,
		);
		expect([...events]).toEqual([
			[_id, { eventId: DERIVED_ID, interviewId: _id, periodId }],
			[secondInterviewId, { eventId: "saved", interviewId: secondInterviewId, periodId }],
		]);
	});
});
