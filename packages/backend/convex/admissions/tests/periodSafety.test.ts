import { getDayTerm, getOsloDay } from "@workspace/shared/time";
import { expect, it } from "vitest";
import {
	buildSubmissionArgs,
	createApplicationFixture,
	insertInterview,
} from "../../../test/admissions-fixtures";
import { finishOperation } from "../../../test/admissions-workflow";
import { asUser, grantRole, insertStudent, insertUser } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

it("publication leaves applications open until deadline", async () => {
	const { adminClient, periodId, t, applicationId, now } = await createApplicationFixture({
		hidden: false,
	});
	const applicant = await insertUser(t, "new@uio.no");
	await insertStudent(t, applicant._id);
	const applicantClient = asUser(t, applicant);
	await insertInterview(t, periodId, applicationId, {
		startAt: Date.now() + 259200000,
		endAt: Date.now() + 260100000,
	});
	await adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 });
	expect(
		await applicantClient.query(api.admissions.queries.applicationContext, { now }),
	).toMatchObject({ isOpen: true });
	expect(await t.query(api.admissions.queries.openApplicationWindow, { now })).not.toBeNull();
	await applicantClient.mutation(
		api.admissions.mutations.saveApplication,
		buildSubmissionArgs(periodId, 0),
	);
	expect(
		await applicantClient.query(api.admissions.queries.applicationContext, { now: now + 86400001 }),
	).toMatchObject({ isOpen: false });
});

it("guarded date edits preserve existing submissions", async () => {
	const { adminClient, applicantClient, periodId, now } = await createApplicationFixture({
		status: "published",
	});
	const extend = {
		periodId,
		expectedRevision: 1,
		settings: { applicationEndAt: now + 36 * 3600000 },
	};
	await expect(
		applicantClient.mutation(api.admissions.board.updateSettings, extend),
	).rejects.toThrow();
	await adminClient.mutation(api.admissions.board.updateSettings, extend);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.period).toMatchObject({
		status: "published",
		applicationEndAt: now + 36 * 3600000,
		revision: 2,
	});
	expect(overview?.candidates).toHaveLength(1);
	await expect(adminClient.mutation(api.admissions.board.updateSettings, extend)).rejects.toThrow(
		"endret",
	);
	for (const settings of [
		{ applicationStartAt: now + 3600000 },
		{ applicationEndAt: now - 10 },
		{ applicationEndAt: now + 72 * 3600000 },
	]) {
		await expect(
			adminClient.mutation(api.admissions.board.updateSettings, {
				...extend,
				expectedRevision: 2,
				settings,
			}),
		).rejects.toThrow();
	}
});

it("changed settings cannot publish an obsolete schedule", async () => {
	const { adminClient, periodId, applicationId, t } = await createApplicationFixture();
	await insertInterview(t, periodId, applicationId);
	const update = adminClient.mutation(api.admissions.board.updateSettings, {
		periodId,
		expectedRevision: 1,
		settings: { duration: 30 },
	});
	await expect(update).rejects.toThrow("intervju");
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.period.duration).toBe(15);
	expect(overview?.interviews[0]?.revision).toBe(1);
});

it("prevents removing a draft interviewer until the draft is cleared", async () => {
	const { adminClient, t, periodId, applicationId, admin } = await createApplicationFixture();
	const [second, third] = await Promise.all(
		["two", "three"].map(async (name) => {
			const person = await insertUser(t, `${name}@ifinavet.no`);
			await grantRole(t, person._id, "internal");
			return person;
		}),
	);
	if (!second || !third) throw new Error("Missing interviewers");
	const buildInterviewer = (userId: typeof admin._id) => ({
		userId,
		selectedCalendarIds: ["navet"],
	});
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			interviewers: [buildInterviewer(admin._id), buildInterviewer(second._id)],
		}),
	);
	await insertInterview(t, periodId, applicationId, { interviewerIds: [admin._id, second._id] });
	await expect(
		adminClient.mutation(api.admissions.board.updateSettings, {
			periodId,
			expectedRevision: 1,
			settings: {},
			interviewers: [buildInterviewer(admin._id), buildInterviewer(third._id)],
		}),
	).rejects.toThrow("utkast");
});

it("soft deletes the period while purging applicant data and allowing the next intake", async () => {
	const { adminClient, applicantClient, periodId, t, admin, applicationId, now } =
		await createApplicationFixture(
			{ hidden: false },
			{ notes: "Private", decision: "rejected", decisionSentAt: Date.now() },
		);
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			roundHistory: [{ decisions: [{ applicationId, decision: "rejected" }] }],
		}),
	);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	await adminClient.mutation(api.admissions.mutations.closePeriod, {
		periodId,
		expectedReview: overview?.closeReview,
	});
	await finishOperation(t, `close-archive:${periodId}`);
	expect(await t.run((ctx) => ctx.db.get(periodId))).toMatchObject({
		deletedAt: expect.any(Number),
		roundHistory: [],
		room: "Beta",
	});
	expect(await t.run((ctx) => ctx.db.get(applicationId))).toBeNull();
	expect(await adminClient.query(api.admissions.queries.adminOverview, { periodId })).toBeNull();
	expect(
		await applicantClient.query(api.admissions.queries.applicationContext, { now }),
	).toBeNull();
	expect(await t.query(api.admissions.queries.openApplicationWindow, { now })).toBeNull();
	expect(await t.mutation(internal.admissions.internal.closeExpiredPeriod, { periodId })).toBe(
		false,
	);
	const helper = await insertUser(t, "nexthelper@ifinavet.no");
	await grantRole(t, helper._id, "internal");
	const next = await adminClient.mutation(api.admissions.mutations.createPeriod, {
		semester: getDayTerm(getOsloDay(Date.now())),
		applicationStartAt: now - 1000,
		applicationEndAt: now + 86400000,
		interviewStartAt: now + 2 * 86400000,
		interviewEndAt: now + 4 * 86400000,
		interviewers: [admin, helper].map((person) => ({
			userId: person._id,
			selectedCalendarIds: [],
		})),
	});
	expect((await adminClient.query(api.admissions.queries.adminOverview, {}))?.period._id).toBe(
		next,
	);
});

it("discards only private drafts without losing applicants or sending cancellations", async () => {
	const { adminClient, applicantClient, periodId, applicationId, t } =
		await createApplicationFixture();
	await insertInterview(t, periodId, applicationId, { manualRoom: false });
	const args = { periodId, expectedRevision: 1 };
	await expect(
		adminClient.mutation(api.admissions.board.updateSettings, {
			...args,
			settings: { room: "Ada" },
		}),
	).rejects.toThrow("utkast");
	await expect(
		applicantClient.mutation(api.admissions.board.discardDrafts, args),
	).rejects.toThrow();
	await expect(
		adminClient.mutation(api.admissions.board.discardDrafts, { ...args, expectedRevision: 0 }),
	).rejects.toThrow("endret");
	await adminClient.mutation(api.admissions.board.discardDrafts, args);
	expect(await t.run((ctx) => ctx.db.query("admissionInterviews").unique())).toMatchObject({
		status: "discarded",
		revision: 2,
	});
	const board = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(board?.interviews).toEqual([]);
	expect(board?.candidates[0]).toMatchObject({ _id: applicationId, interviewStatus: null });
	expect(board?.jobs).toEqual([]);
	await adminClient.mutation(api.admissions.board.updateSettings, {
		...args,
		expectedRevision: 2,
		settings: { duration: 30, room: "Ada" },
	});
});

it("protects approved interviews while publication is queued", async () => {
	const { adminClient, periodId, applicationId, t } = await createApplicationFixture();
	await insertInterview(t, periodId, applicationId, {
		startAt: Date.now() + 259200000,
		endAt: Date.now() + 260100000,
	});
	await adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 });
	await expect(
		adminClient.mutation(api.admissions.board.discardDrafts, { periodId, expectedRevision: 2 }),
	).rejects.toThrow("utkast");
	expect(await t.run((ctx) => ctx.db.query("admissionInterviews").unique())).toMatchObject({
		status: "scheduled",
		revision: 1,
	});
});

it("prevents a longer buffer from crossing lunch", async () => {
	const { adminClient, periodId, t, applicationId, now } = await createApplicationFixture();
	const { convertOsloDateTime: osloDateTimeToEpoch, formatOsloDate } = await import(
		"@workspace/shared/time"
	);
	const startAt = osloDateTimeToEpoch(formatOsloDate(now + 3 * 86400000, "yyyy-MM-dd"), "11:40");
	await insertInterview(t, periodId, applicationId, { startAt, endAt: startAt + 15 * 60000 });
	await expect(
		adminClient.mutation(api.admissions.board.updateSettings, {
			periodId,
			expectedRevision: 1,
			settings: { buffer: 10 },
		}),
	).rejects.toThrow("lunsj");
});

it("preserves an approved invitation while later applications have drafts", async () => {
	const { adminClient, periodId, t, applicationId } = await createApplicationFixture();
	const interviewId = await insertInterview(t, periodId, applicationId, {
		startAt: Date.now() + 259200000,
		endAt: Date.now() + 260100000,
	});
	await adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 });
	await t.run((ctx) => ctx.db.patch(periodId, { status: "open", revision: 3 }));
	await finishOperation(t, `publish:${interviewId}:1`);
	expect((await t.run((ctx) => ctx.db.get(interviewId)))?.publishedAt).toEqual(expect.any(Number));
});
it("rejects creation with an expired deadline", async () => {
	const { t, periodId, now, admin, adminClient } = await createApplicationFixture();
	await t.run((ctx) => ctx.db.patch(periodId, { deletedAt: now, status: "closing" }));
	const helper = await insertUser(t, "helper@ifinavet.no");
	await grantRole(t, helper._id, "internal");
	await expect(
		adminClient.mutation(api.admissions.mutations.createPeriod, {
			semester: getDayTerm(getOsloDay(Date.now())),
			applicationStartAt: now - 3600000,
			applicationEndAt: now - 10,
			interviewStartAt: now + 86400000,
			interviewEndAt: now + 3 * 86400000,
			interviewers: [admin, helper].map((person) => ({
				userId: person._id,
				selectedCalendarIds: [],
			})),
		}),
	).rejects.toThrow("Søknadsfristen");
});

it("cancelInterviewByBoard: private draft", async () => {
	const { t, applicantClient, adminClient, periodId, applicationId, now } =
		await createApplicationFixture();
	await insertInterview(t, periodId, applicationId);
	const args = { applicationId, expectedRevision: 1, idempotencyKey: "private-draft" };
	await expect(
		applicantClient.mutation(api.admissions.mutations.cancelInterviewByBoard, args),
	).rejects.toThrow();
	await adminClient.mutation(api.admissions.mutations.cancelInterviewByBoard, args);
	const context = await applicantClient.query(api.admissions.queries.applicationContext, { now });
	expect(context?.application?.interviewStatus).toBeNull();
	const board = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(board?.jobs).toEqual([]);
	expect(board?.interviews).toEqual([]);
});

it("reopenApplication: private draft", async () => {
	const { t, applicantClient, adminClient, periodId, applicationId } =
		await createApplicationFixture();
	await insertInterview(t, periodId, applicationId);
	await applicantClient.mutation(api.admissions.mutations.reopenApplication, {
		periodId,
		expectedRevision: 1,
	});
	const board = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(board?.jobs).toEqual([]);
	expect(board?.interviews).toEqual([]);
	expect(board?.period.revision).toBe(2);
});
