import { ADMISSION_CONSENT } from "@workspace/shared/admissions";
import { DAY_MS } from "@workspace/shared/time";
import { expect, it } from "vitest";
import {
	buildApplicationFields,
	buildInterviewFields,
	buildSubmissionArgs,
	createApplicationFixture,
	insertInterview,
} from "../../../test/admissions-fixtures";
import { finishOperation } from "../../../test/admissions-workflow";
import { insertStudent } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

import { MAX_APPLICATIONS } from "../rules";

const withdraw = api.admissions.mutations.withdrawApplication;
it("only the applicant can withdraw and release a published interview", async () => {
	const { t, periodId, applicationId, adminClient, applicantClient, now } =
		await createApplicationFixture({ status: "published", applicationEndAt: Date.now() - 1 });
	const interviewId = await insertInterview(t, periodId, applicationId, { publishedAt: now });
	const args = { applicationId, expectedRevision: 1 };
	await expect(adminClient.mutation(withdraw, args)).rejects.toThrow();
	await expect(t.mutation(withdraw, args)).rejects.toThrow();
	await expect(
		applicantClient.mutation(withdraw, { ...args, expectedRevision: 0 }),
	).rejects.toThrow();
	await applicantClient.mutation(withdraw, args);
	expect(await t.run((ctx) => ctx.db.get(applicationId))).toMatchObject({
		status: "withdrawn",
		revision: 2,
	});
	expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({ status: "cancelled" });
	const board = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(board?.candidates).toEqual([]);
	expect(board?.jobs.filter((job) => job.kind === "cancel_interview")).toHaveLength(1);
	await expect(applicantClient.mutation(withdraw, args)).rejects.toThrow();
});

it.each([{ decisionQueuedAt: 1 }, { decisionSentAt: 1 }, { offerStatus: "pending" as const }])(
	"protects queued and sent decisions %o",
	async (fields) => {
		const { applicantClient, applicationId } = await createApplicationFixture({}, fields);
		await expect(
			applicantClient.mutation(withdraw, { applicationId, expectedRevision: 1 }),
		).rejects.toThrow("trekkes");
	},
);

it("hides a withdrawn draft interview and lets the applicant submit again during intake", async () => {
	const { t, periodId, applicationId, applicantClient } = await createApplicationFixture(
		{},
		{ decision: "accepted", reviewedWorkspaceEmail: "test@ifinavet.no" },
	);
	const interviewId = await insertInterview(t, periodId, applicationId);
	await applicantClient.mutation(withdraw, { applicationId, expectedRevision: 1 });
	expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({ status: "discarded" });
	expect(await t.run((ctx) => ctx.db.query("admissionWorkflows").collect())).toHaveLength(0);
	const app = await t.run((ctx) => ctx.db.get(applicationId));
	if (!app) throw new Error("Missing application");
	await insertStudent(t, app.userId);
	await applicantClient.mutation(
		api.admissions.mutations.saveApplication,
		buildSubmissionArgs(periodId, 2),
	);
	const restored = await t.run((ctx) => ctx.db.get(applicationId));
	expect(restored).toMatchObject({
		status: "submitted",
		revision: 3,
		decision: "pending",
		consentVersion: ADMISSION_CONSENT.version,
	});
	expect(restored?.reviewedWorkspaceEmail).toBeUndefined();
});

it("withdraws during publication and cleans the appointment without losing the application", async () => {
	const { t, periodId, adminClient, applicantClient, applicationId } =
		await createApplicationFixture();
	const startAt = Date.now() + 3 * DAY_MS;
	const interviewId = await insertInterview(t, periodId, applicationId, {
		startAt,
		endAt: startAt + 15 * 60 * 1000,
	});
	await adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 });
	await applicantClient.mutation(withdraw, { applicationId, expectedRevision: 1 });
	expect(await t.run((ctx) => ctx.db.get(applicationId))).toMatchObject({ status: "withdrawn" });
	expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({ status: "cancelled" });
});
it.each(["before", "after"])(
	"saveApplication: cancellation finishes %s reapplying",
	async (order) => {
		const { t, periodId, applicationId, applicant, applicantClient, adminClient, now } =
			await createApplicationFixture();
		await insertStudent(t, applicant._id);
		const interviewId = await insertInterview(t, periodId, applicationId, {
			publishedAt: now,
			calendarEventId: "old-calendar-event",
		});
		await applicantClient.mutation(withdraw, { applicationId, expectedRevision: 1 });
		const finish = () => finishOperation(t, `withdraw:${applicationId}:1`);
		if (order === "before") await finish();
		await applicantClient.mutation(
			api.admissions.mutations.saveApplication,
			buildSubmissionArgs(periodId, 2),
		);
		const context = await applicantClient.query(api.admissions.queries.applicationContext, { now });
		expect(context?.application?.interviewStatus).toBeNull();
		const loadBoard = () => adminClient.query(api.admissions.queries.adminOverview, { periodId });
		expect((await loadBoard())?.candidates[0]?.interviewStatus).toBeNull();
		const schedule = await adminClient.query(
			internal.admissions.interviews.schedule.scheduleContext,
			{ periodId },
		);
		expect(schedule.candidates[0]?.existingInterview).toBeNull();
		if (order === "after") {
			const replacement = await insertInterview(t, periodId, applicationId);
			await finish();
			expect((await loadBoard())?.candidates[0]?.interview?._id).toBe(replacement);
		}
		expect(await t.run((ctx) => ctx.db.get(interviewId))).toMatchObject({ status: "discarded" });
	},
);

it("enforces the same interview hours on submitted times as on the form", async () => {
	const { t, periodId, applicant, applicantClient, now } = await createApplicationFixture(
		{},
		{ status: "draft" },
	);
	await insertStudent(t, applicant._id);
	const { formatOsloDate } = await import("@workspace/shared/time");
	const day = formatOsloDate(now + 3 * 86400000, "yyyy-MM-dd");
	for (const start of [480, 547]) {
		await expect(
			applicantClient.mutation(api.admissions.mutations.saveApplication, {
				...buildSubmissionArgs(periodId, 1),
				availability: [{ day, start, end: 660 }],
			}),
		).rejects.toThrow("tider");
	}
});

it("keeps contact details and interview notes in the board view", async () => {
	const { adminClient, applicantClient, applicationId, periodId, now } =
		await createApplicationFixture();
	const note = { applicationId, expectedRevision: 1, note: "Private panel note" };
	await expect(applicantClient.mutation(api.admissions.mutations.addNote, note)).rejects.toThrow();
	await adminClient.mutation(api.admissions.mutations.addNote, note);
	await expect(
		applicantClient.query(api.admissions.queries.adminOverview, { periodId }),
	).rejects.toThrow();
	const context = await applicantClient.query(api.admissions.queries.applicationContext, { now });
	expect(context?.application?._id).toBe(applicationId);
	expect(context?.application).not.toHaveProperty("notes");
	expect(context?.application).not.toHaveProperty("email");
	const board = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(board?.candidates[0]).toMatchObject({
		notes: note.note,
		email: expect.stringContaining("@"),
	});
});

it("scheduleContext: withdrawn applicants at capacity", async () => {
	const { t, adminClient, applicationId, applicant, periodId } = await createApplicationFixture();
	await t.run(async (ctx) => {
		for (let i = 0; i < MAX_APPLICATIONS; i++) {
			const id = await ctx.db.insert(
				"admissionApplications",
				buildApplicationFields(periodId, applicant._id, { status: "withdrawn" }),
			);
			await ctx.db.insert(
				"admissionInterviews",
				buildInterviewFields(periodId, id, { status: i % 2 ? "discarded" : "cancelled" }),
			);
		}
	});
	const interviewId = await insertInterview(t, periodId, applicationId);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.interviews.map((row) => row._id)).toEqual([interviewId]);
	const schedule = await adminClient.query(
		internal.admissions.interviews.schedule.scheduleContext,
		{ periodId },
	);
	expect(schedule.existingInterviews.map((row) => row._id)).toEqual([interviewId]);
});
