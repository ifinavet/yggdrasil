import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { admissionApplicationFixture, insertInterview } from "../../../test/admissions-fixtures";
import { allOperations, operationArgs } from "../../../test/admissions-workflow";
import { api, internal } from "../../_generated/api";
import * as config from "../../iam/config";
import * as google from "../../iam/googleCalendar";
import * as slackModule from "../../iam/slack";
import { trackedEmail } from "../../lib/trackedEmail";
import * as admissionsSlackModule from "../delivery/slack";

const PREVIEWED = "applicant@uio.no";
const CHANGED = "changed@uio.no";
const RECIPIENT_CHANGED = "Mottakeren er endret";

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
});

describe("sendDecision", () => {
	it("refuses changed address", async () => {
		const { t, adminClient, applicant, applicationId } = await admissionApplicationFixture(
			{},
			{ decision: "rejected", decisionRevision: 1 },
		);
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		await expect(
			adminClient.mutation(api.admissions.mutations.sendDecision, {
				applicationId,
				expectedRevision: 1,
				recipient: PREVIEWED,
			}),
		).rejects.toThrow(RECIPIENT_CHANGED);
		expect(await t.run((ctx) => allOperations(ctx))).toEqual([]);
		expect((await t.run((ctx) => ctx.db.get(applicationId)))?.decisionQueuedAt).toBeUndefined();
	});

	it("returns queued decision to review", async () => {
		const { t, adminClient, applicant, applicationId } = await admissionApplicationFixture(
			{},
			{ decision: "rejected", decisionRevision: 1 },
		);
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		const send = api.admissions.mutations.sendDecision;
		const execute = internal.admissions.delivery.actions.execute;
		await adminClient.mutation(send, { applicationId, expectedRevision: 1, recipient: PREVIEWED });
		const firstDelivery = await operationArgs(t, `decision:${applicationId}:1`);
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));

		await t.action(execute, { operation: firstDelivery });
		expect(mail).not.toHaveBeenCalled();
		const released = await t.run((ctx) => ctx.db.get(applicationId));
		expect(released).toMatchObject({ decision: "rejected", revision: 2, decisionRevision: 2 });
		expect(released?.decisionQueuedAt).toBeUndefined();
		expect(released?.decisionSentAt).toBeUndefined();
		const alerts = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.text).toContain("e-postadresse er endret");
		expect(alerts[0]?.text).not.toMatch(/uio\.no/);

		await adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient: CHANGED });
		await t.action(execute, { operation: firstDelivery });
		expect(mail).not.toHaveBeenCalled();
		await t.action(execute, { operation: await operationArgs(t, `decision:${applicationId}:2`) });
		expect(mail).toHaveBeenCalledTimes(1);
		expect(mail.mock.calls[0]?.[1]).toMatchObject({ to: CHANGED });
		expect((await t.run((ctx) => ctx.db.get(applicationId)))?.decisionSentAt).toEqual(
			expect.any(Number),
		);
	});

	it("finishes queued email after address changes", async () => {
		const { t, adminClient, applicant, periodId, applicationId } =
			await admissionApplicationFixture({}, { decision: "rejected", decisionRevision: 1 });
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		await adminClient.mutation(api.admissions.mutations.sendDecision, {
			applicationId,
			expectedRevision: 1,
			recipient: PREVIEWED,
		});
		const idempotencyKey = `admission:decision:${applicationId}:1:rejection`;
		await t.mutation(internal.admissions.delivery.tracking.recordQueued, {
			periodId,
			applicationId,
			kind: "rejection",
			idempotencyKey,
			emailId: "mock",
		});
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));

		await t.action(internal.admissions.delivery.actions.execute, {
			operation: await operationArgs(t, `decision:${applicationId}:1`),
		});
		expect(mail).toHaveBeenCalledTimes(1);
		expect(mail.mock.calls[0]?.[1]).toMatchObject({ to: PREVIEWED, idempotencyKey });
		expect(await t.run((ctx) => ctx.db.get(applicationId))).toMatchObject({
			decisionRevision: 1,
			decisionSentAt: expect.any(Number),
		});
		expect(await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect())).toEqual([]);
	});
});

describe("cancelInterviewByBoard", () => {
	it("refuses changed or missing address", async () => {
		const { t, adminClient, applicant, periodId, applicationId } =
			await admissionApplicationFixture();
		const interviewId = await insertInterview(t, periodId, applicationId, {
			publishedAt: Date.now(),
		});
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		const args = { applicationId, expectedRevision: 1, idempotencyKey: "cancel" };
		const cancel = api.admissions.mutations.cancelInterviewByBoard;
		for (const reviewed of [{ recipient: PREVIEWED }, {}])
			await expect(adminClient.mutation(cancel, { ...args, ...reviewed })).rejects.toThrow(
				RECIPIENT_CHANGED,
			);
		expect(await t.run((ctx) => allOperations(ctx))).toEqual([]);
		expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({
			status: "scheduled",
			revision: 1,
		});
		await adminClient.mutation(cancel, { ...args, recipient: CHANGED });
		expect(await t.run((ctx) => allOperations(ctx))).toMatchObject([
			{ kind: "cancel_interview", recipient: CHANGED, notifyApplicant: true },
		]);
	});

	it("clears calendar without email", async () => {
		const { t, admin, adminClient, applicant, periodId, applicationId } =
			await admissionApplicationFixture();
		const interviewId = await insertInterview(t, periodId, applicationId, {
			publishedAt: Date.now(),
			interviewerIds: [admin._id],
			calendarEventId: "calendar-event",
			calendarOwnerId: admin._id,
		});
		const cancelEvent = vi.fn().mockResolvedValue(undefined);
		vi.spyOn(config, "googleConfig").mockReturnValue({} as never);
		vi.spyOn(google, "googleCalendarClient").mockReturnValue({
			getEvent: vi.fn().mockResolvedValue({
				extendedProperties: {
					shared: { navetAdmissionsPeriodId: periodId, navetAdmissionsInterviewId: interviewId },
				},
			}),
			cancelEvent,
		} as never);
		vi.spyOn(admissionsSlackModule, "admissionsSlack").mockReturnValue({} as never);
		vi.spyOn(admissionsSlackModule, "ensureAdmissionsChannel").mockResolvedValue("channel");
		const slackNotice = vi
			.spyOn(slackModule, "postSlackNotice")
			.mockResolvedValue(undefined as never);
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		await adminClient.mutation(api.admissions.mutations.cancelInterviewByBoard, {
			applicationId,
			expectedRevision: 1,
			idempotencyKey: "cancel",
			recipient: PREVIEWED,
		});
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		const operation = await operationArgs(t, "cancel");
		const failure = await t
			.action(internal.admissions.delivery.actions.execute, { operation })
			.catch((error: unknown) => error);

		expect(cancelEvent, "calendar event was not cancelled").toHaveBeenCalledWith(
			"primary",
			"calendar-event",
		);
		expect(failure).toBeNull();
		expect(slackNotice).toHaveBeenCalledTimes(1);
		expect(mail).not.toHaveBeenCalled();
		const alerts = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.text).toContain("e-postadresse er endret");
		expect(alerts[0]?.text).not.toMatch(/uio\.no/);
	});
});
