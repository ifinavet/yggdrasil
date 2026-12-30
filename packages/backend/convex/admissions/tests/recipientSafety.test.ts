import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApplicationFixture, insertInterview } from "../../../test/admissions-fixtures";
import {
	finishOperation,
	loadOperationArgs,
	loadOperations,
} from "../../../test/admissions-workflow";
import { api, internal } from "../../_generated/api";
import * as config from "../../iam/config";
import * as google from "../../iam/googleCalendar";
import * as slackModule from "../../iam/slack";
import { trackedEmail } from "../../lib/trackedEmail";
import * as admissionsSlackModule from "../delivery/slack";
import { findCurrentInterview } from "../queries";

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
		const { t, adminClient, applicant, applicationId } = await createApplicationFixture(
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
		expect(await t.run((ctx) => loadOperations(ctx))).toEqual([]);
		expect((await t.run((ctx) => ctx.db.get(applicationId)))?.decisionQueuedAt).toBeUndefined();
	});

	it("returns queued decision to review", async () => {
		const { t, adminClient, applicant, applicationId } = await createApplicationFixture(
			{},
			{ decision: "rejected", decisionRevision: 1 },
		);
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		const send = api.admissions.mutations.sendDecision;
		const execute = internal.admissions.delivery.actions.execute;
		await adminClient.mutation(send, { applicationId, expectedRevision: 1, recipient: PREVIEWED });
		const firstDelivery = await loadOperationArgs(t, `decision:${applicationId}:1`);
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
		await t.action(execute, {
			operation: await loadOperationArgs(t, `decision:${applicationId}:2`),
		});
		expect(mail).toHaveBeenCalledTimes(1);
		expect(mail.mock.calls[0]?.[1]).toMatchObject({ to: CHANGED });
		expect((await t.run((ctx) => ctx.db.get(applicationId)))?.decisionSentAt).toEqual(
			expect.any(Number),
		);
	});

	it("finishes queued email after address changes", async () => {
		const { t, adminClient, applicant, periodId, applicationId } = await createApplicationFixture(
			{},
			{ decision: "rejected", decisionRevision: 1 },
		);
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
			operation: await loadOperationArgs(t, `decision:${applicationId}:1`),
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
		const { t, adminClient, applicant, periodId, applicationId } = await createApplicationFixture();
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
		expect(await t.run((ctx) => loadOperations(ctx))).toEqual([]);
		expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({
			status: "scheduled",
			revision: 1,
		});
		await adminClient.mutation(cancel, { ...args, recipient: CHANGED });
		expect(await t.run((ctx) => loadOperations(ctx))).toMatchObject([
			{ kind: "cancel_interview", recipient: CHANGED, notifyApplicant: true },
		]);
	});

	it("clears calendar without email", async () => {
		const { t, admin, adminClient, applicant, periodId, applicationId } =
			await createApplicationFixture();
		const interviewId = await insertInterview(t, periodId, applicationId, {
			publishedAt: Date.now(),
			interviewerIds: [admin._id],
			calendarEventId: "calendar-event",
			calendarOwnerId: admin._id,
		});
		const cancelEvent = vi.fn().mockResolvedValue(undefined);
		vi.spyOn(config, "readGoogleConfig").mockReturnValue({} as never);
		vi.spyOn(google, "createCalendarClient").mockReturnValue({
			getEvent: vi.fn().mockResolvedValue({
				extendedProperties: {
					shared: { navetAdmissionsPeriodId: periodId, navetAdmissionsInterviewId: interviewId },
				},
			}),
			cancelEvent,
		} as never);
		vi.spyOn(admissionsSlackModule, "createAdmissionsSlack").mockReturnValue({} as never);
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
		const operation = await loadOperationArgs(t, "cancel");
		const failure = await t
			.action(internal.admissions.delivery.actions.execute, { operation })
			.catch((error: unknown) => error);

		expect(cancelEvent, "calendar event was not cancelled").toHaveBeenCalledWith(
			"primary",
			"calendar-event",
			"all",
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

describe("closePeriod", () => {
	const COUNTS = { undecided: 1, pendingOffers: 0, futureInterviews: 1, unsentDecisions: 0 };

	async function createCloseFixture() {
		const fixture = await createApplicationFixture();
		const { t, adminClient, periodId, applicationId } = fixture;
		await insertInterview(t, periodId, applicationId, { publishedAt: Date.now() });
		const review = async () =>
			(await adminClient.query(api.admissions.queries.adminOverview, { periodId }))?.closeReview;
		const close = (expectedReview?: string) =>
			adminClient.mutation(api.admissions.mutations.closePeriod, {
				periodId,
				force: true,
				expectedReview,
				expectedCounts: COUNTS,
			});
		return { ...fixture, review, close };
	}

	it("refuses to close when an address changed after the review", async () => {
		const { t, applicant, periodId, review, close } = await createCloseFixture();
		const reviewed = await review();
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		await expect(close(reviewed)).rejects.toThrow("Kontroller kandidatene");
		expect(await t.run((ctx) => loadOperations(ctx))).toEqual([]);
		expect((await t.run((ctx) => ctx.db.get(periodId)))?.status).not.toBe("closing");

		await close(await review());
		expect(await t.run((ctx) => loadOperations(ctx))).toMatchObject([
			{ kind: "cancel_interview", recipient: CHANGED, notifyApplicant: true },
		]);
	});

	it("holds a queued cancellation when the address changes before sending", async () => {
		const { t, admin, applicant, applicationId, review, close } = await createCloseFixture();
		await t.run(async (ctx) => {
			const interview = await findCurrentInterview(ctx, applicationId);
			if (!interview) throw new Error("Expected an interview");
			await ctx.db.patch(interview._id, {
				interviewerIds: [admin._id],
				calendarOwnerId: admin._id,
			});
		});
		vi.spyOn(config, "readGoogleConfig").mockReturnValue({} as never);
		vi.spyOn(google, "createCalendarClient").mockReturnValue({
			getEvent: vi.fn().mockResolvedValue(null),
		} as never);
		vi.spyOn(admissionsSlackModule, "createAdmissionsSlack").mockReturnValue({} as never);
		vi.spyOn(admissionsSlackModule, "ensureAdmissionsChannel").mockResolvedValue("channel");
		vi.spyOn(slackModule, "postSlackNotice").mockResolvedValue(undefined as never);
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		await close(await review());
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		const [operation] = await t.run((ctx) => loadOperations(ctx));
		if (!operation) throw new Error("Expected a cancellation");
		await t.action(internal.admissions.delivery.actions.execute, {
			operation: await loadOperationArgs(t, operation.idempotencyKey),
		});
		expect(mail).not.toHaveBeenCalled();
		const alerts = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.text).toContain("e-postadresse er endret");
	});

	it("closes without emailing a deleted applicant", async () => {
		const { t, applicant, review, close } = await createCloseFixture();
		await t.run((ctx) => ctx.db.patch(applicant._id, { deleted: true }));
		await close(await review());
		const [operation] = await t.run((ctx) => loadOperations(ctx));
		expect(operation).toMatchObject({ kind: "cancel_interview", notifyApplicant: false });
		expect(operation?.recipient).toBeUndefined();
	});

	async function createExpiredFixture() {
		const fixture = await createCloseFixture();
		const { t, admin, periodId, applicationId } = fixture;
		const interviewId = await t.run(async (ctx) => {
			const interview = await findCurrentInterview(ctx, applicationId);
			if (!interview) throw new Error("Expected an interview");
			await ctx.db.patch(interview._id, {
				interviewerIds: [admin._id],
				calendarOwnerId: admin._id,
				calendarEventId: "calendar-event",
			});
			await ctx.db.patch(periodId, { retentionAt: Date.now() - 1 });
			return interview._id;
		});
		const cancelEvent = vi.fn().mockResolvedValue(undefined);
		vi.spyOn(config, "readGoogleConfig").mockReturnValue({} as never);
		vi.spyOn(google, "createCalendarClient").mockReturnValue({
			getEvent: vi.fn().mockResolvedValue({
				extendedProperties: {
					shared: { navetAdmissionsPeriodId: periodId, navetAdmissionsInterviewId: interviewId },
				},
			}),
			cancelEvent,
		} as never);
		vi.spyOn(admissionsSlackModule, "createAdmissionsSlack").mockReturnValue({} as never);
		vi.spyOn(admissionsSlackModule, "ensureAdmissionsChannel").mockResolvedValue("channel");
		vi.spyOn(slackModule, "postSlackNotice").mockResolvedValue(undefined as never);
		const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
		const cancel = async () => {
			const [operation] = await t.run((ctx) => loadOperations(ctx));
			if (!operation) throw new Error("Expected a cancellation");
			await t.action(internal.admissions.delivery.actions.execute, {
				operation: await loadOperationArgs(t, operation.idempotencyKey),
			});
			return operation;
		};
		return { ...fixture, cancelEvent, mail, cancel };
	}

	it("clears the calendar and data without any email when it closes automatically", async () => {
		const { t, applicant, periodId, applicationId, cancelEvent, mail, cancel } =
			await createExpiredFixture();
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		await t.mutation(internal.admissions.internal.closeExpiredPeriod, { periodId });
		const operation = await cancel();
		expect(operation).toMatchObject({
			kind: "cancel_interview",
			notifyApplicant: false,
			silent: true,
		});
		expect(operation.recipient).toBeUndefined();
		expect(cancelEvent).toHaveBeenCalledExactlyOnceWith("primary", "calendar-event", "none");
		expect(mail).not.toHaveBeenCalled();

		await finishOperation(t, operation.idempotencyKey);
		await finishOperation(t, `close-archive:${periodId}`);
		expect(await t.run((ctx) => ctx.db.get(applicationId))).toBeNull();
		expect((await t.run((ctx) => ctx.db.get(periodId)))?.deletedAt).toBeDefined();
		expect(mail).not.toHaveBeenCalled();
	});

	it("sends no email when a late manual close has an outdated review", async () => {
		const { t, applicant, review, close, cancelEvent, mail, cancel } = await createExpiredFixture();
		const reviewed = await review();
		await t.run((ctx) => ctx.db.patch(applicant._id, { email: CHANGED }));
		await close(reviewed);
		await cancel();
		expect(cancelEvent).toHaveBeenCalledExactlyOnceWith("primary", "calendar-event", "none");
		expect(mail).not.toHaveBeenCalled();
	});

	it("emails the confirmed address when a late manual close was reviewed", async () => {
		const { review, close, cancelEvent, mail, cancel } = await createExpiredFixture();
		await close(await review());
		await cancel();
		expect(cancelEvent).toHaveBeenCalledExactlyOnceWith("primary", "calendar-event", "all");
		expect(mail).toHaveBeenCalledExactlyOnceWith(
			expect.anything(),
			expect.objectContaining({ to: PREVIEWED }),
		);
	});

	it("holds a cancellation email that has no confirmed address", async () => {
		const { t, review, close, mail } = await createExpiredFixture();
		await close(await review());
		const [operation] = await t.run((ctx) => loadOperations(ctx));
		if (!operation) throw new Error("Expected a cancellation");
		const { recipient: _, ...unconfirmed } = await loadOperationArgs(t, operation.idempotencyKey);
		await t.action(internal.admissions.delivery.actions.execute, { operation: unconfirmed });
		expect(mail).not.toHaveBeenCalled();
		const alerts = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.text).toContain("ikke bekreftet");
	});
});
