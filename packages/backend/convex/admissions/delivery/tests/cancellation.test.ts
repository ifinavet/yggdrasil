import { expect, it } from "vitest";
import { createApplicationFixture, insertInterview } from "../../../../test/admissions-fixtures";
import { loadOperations } from "../../../../test/admissions-workflow";
import { internal } from "../../../_generated/api";

async function createCancelledInterviewFixture() {
	const { t, periodId, applicationId, now } = await createApplicationFixture();
	const interviewId = await insertInterview(t, periodId, applicationId, {
		startAt: now + 172_800_000,
		endAt: now + 173_700_000,
		status: "cancelled",
		revision: 2,
	});
	return { t, periodId, applicationId, interviewId };
}

it("compensates for a late publish after board cancellation and notifies if its invite was delivered", async () => {
	const { t, periodId, applicationId, interviewId } = await createCancelledInterviewFixture();
	await t.run((ctx) =>
		ctx.db.insert("admissionDeliveries", {
			periodId,
			applicationId,
			kind: "interview_invite",
			idempotencyKey: `admission:interview:${interviewId}:1:invite`,
			emailId: "resend-invite",
			status: "sent",
		}),
	);

	await t.mutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, {
		periodId,
		interviewId,
		publishedRevision: 1,
		recipient: "applicant@uio.no",
	});
	await t.mutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, {
		periodId,
		interviewId,
		publishedRevision: 1,
		recipient: "applicant@uio.no",
	});
	const jobs = await t.run((ctx) => loadOperations(ctx));
	expect(jobs).toHaveLength(1);
	expect(jobs[0]).toMatchObject({
		kind: "cancel_interview",
		periodId,
		applicationId,
		interviewId,
		revision: 2,
		notifyApplicant: true,
		recipient: "applicant@uio.no",
		silent: false,
		state: "inProgress",
	});
});

it("stays silent when a late publish is cleaned up after an automatic close", async () => {
	const { t, periodId, applicationId, interviewId } = await createCancelledInterviewFixture();
	await t.run(async (ctx) => {
		await ctx.db.insert("admissionDeliveries", {
			periodId,
			applicationId,
			kind: "interview_invite",
			idempotencyKey: `admission:interview:${interviewId}:1:invite`,
			emailId: "resend-invite",
			status: "sent",
		});
		await ctx.db.patch(periodId, { status: "closing", retentionAt: Date.now() - 1 });
	});
	await t.mutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, {
		periodId,
		interviewId,
		publishedRevision: 1,
		recipient: "applicant@uio.no",
	});
	const [job] = await t.run((ctx) => loadOperations(ctx));
	expect(job).toMatchObject({ kind: "cancel_interview", notifyApplicant: false, silent: true });
	expect(job?.recipient).toBeUndefined();
});

it("does not notify after open-period cancellation when no invite was delivered", async () => {
	const { t, periodId, interviewId } = await createCancelledInterviewFixture();

	await t.mutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, {
		periodId,
		interviewId,
		publishedRevision: 1,
	});
	const jobs = await t.run((ctx) => loadOperations(ctx));
	expect(jobs).toHaveLength(1);
	expect(jobs[0]?.notifyApplicant).toBe(false);
});

it("cleans up a late calendar insert after withdrawal cleanup already completed", async () => {
	const { t, periodId, interviewId } = await createCancelledInterviewFixture();
	await t.run((ctx) => ctx.db.patch(interviewId, { status: "discarded" }));
	const args = { periodId, interviewId, publishedRevision: 1 };
	expect(
		await t.mutation(internal.admissions.delivery.cancellation.queueStalePublishCleanup, args),
	).toBe(true);
	expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({ status: "cancelled" });
	expect(await t.run((ctx) => loadOperations(ctx))).toMatchObject([
		{ kind: "cancel_interview", withdrawal: true },
	]);
});
