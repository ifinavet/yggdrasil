import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { describe, expect, it } from "vitest";
import { summarizeDistribution } from "./summary";

type Application = Doc<"companyApplications">;

function application(id: string, overrides: Partial<Application>): Application {
	return {
		_id: id as Id<"companyApplications">,
		status: "applied",
		...overrides,
	} as Application;
}

describe("summarizeDistribution", () => {
	it("lists confirmed applications without an event as needing one", () => {
		const needs = application("needs", { status: "confirmed", assignedDate: "2027-02-09" });
		const hasEvent = application("has-event", {
			status: "confirmed",
			assignedDate: "2027-02-16",
			eventId: "event" as Id<"events">,
		});
		const offered = application("offered", { status: "offer_sent", assignedDate: "2027-02-23" });
		const withdrawn = application("withdrawn", { status: "withdrawn", assignedDate: "2027-03-02" });

		expect(
			summarizeDistribution([needs, hasEvent, offered, withdrawn]).needingEvent.map(
				({ _id }) => _id,
			),
		).toEqual(["needs"]);
	});
});
