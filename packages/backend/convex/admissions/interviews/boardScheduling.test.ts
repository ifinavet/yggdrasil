import {
	ADMISSION_SCHEDULING_DEFAULTS,
	makeSchedulingSlots,
	matchInterviews,
	suggestSlots,
} from "@workspace/shared/admissions";
import { expect, it } from "vitest";
import {
	admissionApplicationFixture,
	applicationFields,
	insertInterview,
} from "../../../test/admissions-fixtures";
import { stageOperation } from "../../../test/admissions-workflow";
import { insertUser } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

async function mixedSchedule() {
	const fixture = await admissionApplicationFixture();
	const { t, periodId, applicationId, now } = fixture;
	const other = await insertUser(t, "second@uio.no");
	const draft = await t.run((ctx) =>
		ctx.db.insert("admissionApplications", applicationFields(periodId, other._id)),
	);
	await insertInterview(t, periodId, applicationId, {
		publishedAt: now,
		startAt: now + 3 * 86400000,
		endAt: now + 3 * 86400000 + 900000,
	});
	await insertInterview(t, periodId, draft, {
		startAt: now + 4 * 86400000,
		endAt: now + 4 * 86400000 + 900000,
	});
	return { ...fixture, draft };
}

it("draft room changes remain private", async () => {
	const { periodId, applicationId, draft, adminClient } = await mixedSchedule();
	await adminClient.mutation(api.admissions.board.assignRooms, {
		periodId,
		expectedRevision: 1,
		applicationIds: [applicationId, draft],
		recipientIds: [applicationId],
		room: "Java",
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(
		overview?.jobs.filter((job) => job.kind === "publish").map((job) => job.applicationId),
	).toEqual([applicationId]);
	expect(overview?.period.status).toBe("open");
	expect(overview?.interviews.map((row) => row.room)).toEqual(["Java", "Java"]);
});

it("room conflicts ignore case", async () => {
	const { t, periodId, applicationId, draft, adminClient } = await mixedSchedule();
	const first = (
		await adminClient.query(api.admissions.queries.adminOverview, { periodId })
	)?.interviews.find((row) => row.applicationId === applicationId);
	if (!first) throw new Error("No interview");
	const other = (
		await adminClient.query(api.admissions.queries.adminOverview, { periodId })
	)?.interviews.find((row) => row.applicationId === draft);
	if (!other) throw new Error("No draft");
	await t.run((ctx) =>
		ctx.db.patch(other._id, { room: "Java", startAt: first.startAt, endAt: first.endAt }),
	);
	await expect(
		adminClient.mutation(api.admissions.board.assignRooms, {
			periodId,
			expectedRevision: 1,
			applicationIds: [draft],
			room: " beta ",
		}),
	).rejects.toThrow("allerede i bruk");
});

const day = "2027-01-12";
const settings = { ...ADMISSION_SCHEDULING_DEFAULTS, dayEnd: 560, breaks: [] };
const team = ["A", "B", "C", "D"].map((id) => ({ id, busy: [] }));
const available = { id: "first", availability: [{ day, start: 540, end: 555 }] };

it("candidate availability excludes panel buffer", () => {
	const slots = makeSchedulingSlots(settings, [day]);
	expect(matchInterviews([available], slots, team)).toHaveLength(1);
	expect(suggestSlots(available, slots, team, [])[0]?.withinAvailability).toBe(true);
	expect(
		matchInterviews([available], slots, [
			{ id: "busy", busy: [{ day, start: 555, end: 560 }] },
			{ id: "free", busy: [] },
		]),
	).toHaveLength(0);
});

it("parallel rooms use separate panels without duplicating a room", () => {
	const slots = makeSchedulingSlots({ ...settings, additionalRooms: ["Java"] }, [day]);
	const candidates = ["one", "two", "three"].map((id) => ({ ...available, id }));
	const assigned = matchInterviews(candidates, slots, team);
	expect(assigned.map((row) => slots.find((slot) => slot.id === row.slotId)?.room).sort()).toEqual([
		"Beta",
		"Java",
	]);
	expect(new Set(assigned.flatMap((row) => row.interviewers)).size).toBe(4);
	expect(matchInterviews(candidates, slots, team.slice(0, 3))).toHaveLength(1);
});

it("rejects duplicate room aliases before saving settings", async () => {
	const { adminClient, periodId } = await admissionApplicationFixture();
	await expect(
		adminClient.mutation(api.admissions.board.updateSettings, {
			periodId,
			expectedRevision: 1,
			settings: { additionalRooms: [" beta "] },
		}),
	).rejects.toThrow("ulike rom");
});

it("cancelled interviews remain distinct", async () => {
	const { adminClient, t, periodId, applicationId } = await admissionApplicationFixture();
	await insertInterview(t, periodId, applicationId, { status: "cancelled" });
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.interviewStatus).toBe("cancelled");
	expect(overview?.interviews).toHaveLength(0);
});

it("assigns an existing extra room to a draft", async () => {
	const { adminClient, periodId, draft } = await mixedSchedule();
	await adminClient.mutation(api.admissions.board.updateSettings, {
		periodId,
		expectedRevision: 1,
		settings: { additionalRooms: ["Java"] },
	});
	await adminClient.mutation(api.admissions.board.assignRooms, {
		periodId,
		expectedRevision: 2,
		applicationIds: [draft],
		room: "Java",
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.interviews.find((row) => row.applicationId === draft)?.room).toBe("Java");
});

it("blocks publication when a draft candidate has since been rejected", async () => {
	const { adminClient, periodId, draft } = await mixedSchedule();
	await adminClient.mutation(api.admissions.mutations.setDecision, {
		applicationId: draft,
		expectedRevision: 1,
		decision: "rejected",
	});
	await expect(
		adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 }),
	).rejects.toThrow("vedtak");
});

it("a different panel can use the room immediately after the interview", async () => {
	const { t, periodId, applicationId, draft, adminClient } = await mixedSchedule();
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	const first = overview?.interviews.find((row) => row.applicationId === applicationId);
	const other = overview?.interviews.find((row) => row.applicationId === draft);
	if (!first || !other) throw new Error("Missing interviews");
	await t.run((ctx) =>
		ctx.db.patch(other._id, { room: "Java", startAt: first.endAt, endAt: first.endAt + 900000 }),
	);
	await adminClient.mutation(api.admissions.board.assignRooms, {
		periodId,
		expectedRevision: 1,
		applicationIds: [draft],
		room: "Beta",
	});
	const next = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(next?.interviews.find((row) => row._id === other._id)?.room).toBe("Beta");
});

it("suggests distinct times for a panel across rooms and joins adjacent availability", () => {
	const slots = makeSchedulingSlots(
		{ ...settings, dayEnd: 600, additionalRooms: ["Java", "Ada"] },
		[day],
	);
	const suggestions = suggestSlots(
		{
			id: "a",
			availability: [
				{ day, start: 540, end: 550 },
				{ day, start: 550, end: 555 },
			],
		},
		slots,
		team,
		[],
	);
	expect(suggestions.map((row) => row.slot.start)).toEqual([540, 560, 580]);
	expect(suggestions[0]?.withinAvailability).toBe(true);
});

it("publish: expired notice", async () => {
	const now = Date.now();
	const { t, periodId, applicationId, adminClient } = await admissionApplicationFixture({
		interviewStartAt: now,
	});
	const startAt = now + 86400000;
	await insertInterview(t, periodId, applicationId, { startAt, endAt: startAt + 900000 });
	await expect(
		adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 }),
	).rejects.toThrow("48 timer");
});

it("deliveryContext: rejected interviewee", async () => {
	const { t, periodId, applicationId, now } = await admissionApplicationFixture({
		status: "published",
	});
	const interviewId = await insertInterview(t, periodId, applicationId);
	const delivery = () =>
		t.query(internal.admissions.internal.deliveryContext, {
			operation: {
				kind: "publish",
				periodId,
				applicationId,
				interviewId,
				revision: 1,
				dueAt: now,
				idempotencyKey: "publish",
			},
		});
	expect(await delivery()).not.toBeNull();
	await t.run((ctx) => ctx.db.patch(applicationId, { decision: "rejected", decisionSentAt: now }));
	expect(await delivery()).toBeNull();
});

it("assignRooms: new recipient after preview", async () => {
	const { adminClient, periodId, applicationId, draft, t, now } = await mixedSchedule();
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	const interview = overview?.interviews.find((row) => row.applicationId === draft);
	if (!interview) throw new Error("Missing draft");
	await t.run((ctx) => ctx.db.patch(interview._id, { publishedAt: now }));
	await expect(
		adminClient.mutation(api.admissions.board.assignRooms, {
			periodId,
			expectedRevision: 1,
			applicationIds: [applicationId, draft],
			room: "Java",
			recipientIds: [applicationId],
		}),
	).rejects.toThrow("Mottakerlisten");
	expect((await t.run((ctx) => ctx.db.get(interview._id)))?.room).toBe("Beta");
});

it("assignRooms: partial publication", async () => {
	const { t, adminClient, periodId, applicationId, draft, now } = await mixedSchedule();
	const before = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	const interview = before?.interviews.find((row) => row.applicationId === draft);
	if (!interview) throw new Error("Missing interview");
	await t.run(async (ctx) => {
		await ctx.db.patch(interview._id, { calendarEventId: "existing-event" });
		await stageOperation(ctx, {
			kind: "publish",
			periodId,
			applicationId: draft,
			interviewId: interview._id,
			revision: 1,
			idempotencyKey: `publish:${interview._id}:1`,
			state: "failed",
			dueAt: now,
		});
	});
	await expect(
		adminClient.mutation(api.admissions.board.assignRooms, {
			periodId,
			expectedRevision: 1,
			applicationIds: [applicationId, draft],
			recipientIds: [applicationId],
			room: "Ada",
		}),
	).rejects.toThrow("publisering");
	const after = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(after?.period.revision).toBe(1);
	expect(after?.interviews.map((row) => row.room)).toEqual(["Beta", "Beta"]);
	expect(after?.jobs.map((job) => job.state)).toEqual(["failed"]);
});
