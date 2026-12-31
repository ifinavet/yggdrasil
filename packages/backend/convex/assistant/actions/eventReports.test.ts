import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { createReportQuestions } from "@workspace/shared/feedback/report";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { insertEvent, requireValue, runLive, setup } from "../../../test/fixtures";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";

const event = "Høstbedpres";
const recipientEmail = "kontakt@testbedrift.no";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("APP_ENV", "local");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function setupReport(overrides: Partial<Doc<"feedbackReports">> = {}, ageInDays = 20) {
	const { t, companyId } = await setup();
	const intern = await setupMember(t);
	const eventStart = Date.now() - ageInDays * DAY_MS;
	const eventId = await insertEvent(t, companyId, { title: event, eventStart });
	const reportId = await t.run(async (ctx) => {
		const campaignId = await ctx.db.insert("feedbackCampaigns", {
			eventId,
			status: "closed",
			opensAt: eventStart,
			closesAt: eventStart + DAY_MS,
			generation: 1,
		});
		return ctx.db.insert("feedbackReports", {
			campaignId,
			eventId,
			eventTitle: event,
			eventStart,
			companyName: "Testbedrift",
			recipientEmail,
			status: "draft",
			questions: createReportQuestions(defaultFeedbackFields),
			totalResponses: 12,
			buildCursor: null,
			revision: 0,
			retentionAt: Date.now() + 90 * DAY_MS,
			...overrides,
		});
	});
	const getReport = async () => requireValue(await runLive(t, (ctx) => ctx.db.get(reportId)));
	return { t, intern, reportId, getReport };
}

describe("the feedback report", () => {
	it("is sent to the company, sent again when it failed, and closed", async () => {
		const { t, intern, reportId, getReport } = await setupReport();
		const { card } = await intern.runAction("events.sendReport", { event });
		expect(card?.changes).toEqual([
			{ label: "Arrangement", to: event },
			{ label: "E-post til", to: recipientEmail },
			{ label: "Svar", to: "12 studenter" },
		]);
		expect(await getReport()).toMatchObject({ status: "approved", approvedBy: intern._id });
		expect(await intern.getProblem("events.sendReport", { event })).toContain("allerede godkjent");
		expect(await intern.getProblem("events.resendReport", { event })).toContain("ikke sendes");

		await t.run((ctx) => ctx.db.patch(reportId, { deliveryStatus: "failed" }));
		await intern.runAction("events.resendReport", { event });
		expect(await getReport()).toMatchObject({ deliveryStatus: "pending", deliveryAttempt: 1 });

		await intern.runAction("events.removeReportLink", { event });
		expect(await getReport()).toMatchObject({ status: "revoked" });
		expect(await intern.getProblem("events.removeReportLink", { event })).toContain("ikke delt");
	});

	it("is closed as long as the report is kept, also when the event is old", async () => {
		const { intern, getReport } = await setupReport({ status: "approved" }, 400);
		await intern.runAction("events.removeReportLink", { event });
		expect(await getReport()).toMatchObject({ status: "revoked" });
	});

	it("goes to another address when the user says so", async () => {
		const { intern, getReport } = await setupReport({ recipientEmail: "" });
		expect(await intern.getProblem("events.sendReport", { event })).toContain("hvilken adresse");
		await intern.runAction("events.sendReport", { event, recipientEmail: "ny@testbedrift.no" });
		expect(await getReport()).toMatchObject({ recipientEmail: "ny@testbedrift.no" });
	});

	it.each([
		["is not finished", { status: "building" as const }, "ingen ferdig rapport"],
		["has no answers", { totalResponses: 0 }, "ingen svar"],
	])("is not sent when it %s", async (_, overrides, problem) => {
		const { intern, getReport } = await setupReport(overrides);
		expect(await intern.getProblem("events.sendReport", { event })).toContain(problem);
		expect((await getReport()).approvedAt).toBeUndefined();
	});

	it("is described with the event, without what the students wrote", async () => {
		const { intern } = await setupReport();
		const { events } = await intern.caller.query(internal.assistant.eventDetails.search, { event });
		expect(events).toMatchObject([
			{
				title: event,
				details: {
					feedbackReport: {
						status: "ikke sendt til bedriften",
						recipientEmail,
						totalResponses: 12,
					},
				},
			},
		]);
	});
});
