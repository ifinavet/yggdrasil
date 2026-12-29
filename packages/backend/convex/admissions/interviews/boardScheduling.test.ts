import {
	ADMISSION_SCHEDULING_DEFAULTS,
	makeSchedulingSlots,
	matchInterviews,
	suggestSlots,
} from "@workspace/shared/admissions";
import { expect, it } from "vitest";
import {
	buildApplicationFields,
	createApplicationFixture,
	insertInterview,
} from "../../../test/admissions-fixtures";
import { loadOperationArgs, stageOperation } from "../../../test/admissions-workflow";
import { asUser, getRefusalMessage, grantRole, insertUser } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

async function createMixedSchedule() {
	const fixture = await createApplicationFixture();
	const { t, periodId, applicationId, now } = fixture;
	const secondUser = await insertUser(t, "second@uio.no");
	const draft = await t.run((ctx) =>
		ctx.db.insert("admissionApplications", buildApplicationFields(periodId, secondUser._id)),
	);
	const startAt = now + 3 * 86400000;
	const first = { startAt, endAt: startAt + 900000 };
	await insertInterview(t, periodId, applicationId, { ...first, publishedAt: now });
	const draftId = await insertInterview(t, periodId, draft, {
		startAt: now + 4 * 86400000,
		endAt: now + 4 * 86400000 + 900000,
	});
	const assignment = {
		periodId,
		expectedRevision: 1,
		applicationIds: [applicationId, draft],
		recipients: [{ applicationId, revision: 1, email: "applicant@uio.no" }],
		room: "Java",
	};
	return { ...fixture, draft, draftId, first, assignment };
}

it("draft room changes remain private", async () => {
	const { periodId, applicationId, assignment, adminClient } = await createMixedSchedule();
	await adminClient.mutation(api.admissions.board.assignRooms, assignment);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(
		overview?.jobs.filter((job) => job.kind === "publish").map((job) => job.applicationId),
	).toEqual([applicationId]);
	expect(overview?.period.status).toBe("open");
	expect(overview?.interviews.map((row) => row.room)).toEqual(["Java", "Java"]);
});

it("room conflicts ignore case", async () => {
	const { t, periodId, draft, draftId, first, adminClient } = await createMixedSchedule();
	await t.run((ctx) => ctx.db.patch(draftId, { room: "Java", ...first }));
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
	const { adminClient, periodId } = await createApplicationFixture();
	await expect(
		adminClient.mutation(api.admissions.board.updateSettings, {
			periodId,
			expectedRevision: 1,
			settings: { additionalRooms: [" beta "] },
		}),
	).rejects.toThrow("ulike rom");
});

it("cancelled interviews remain distinct", async () => {
	const { adminClient, t, periodId, applicationId } = await createApplicationFixture();
	await insertInterview(t, periodId, applicationId, { status: "cancelled" });
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.interviewStatus).toBe("cancelled");
	expect(overview?.interviews).toHaveLength(0);
});

it("assigns an existing extra room to a draft", async () => {
	const { adminClient, periodId, draft } = await createMixedSchedule();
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

it("refuses publication by members who are not admins, also of an unknown period", async () => {
	const { t, periodId } = await createMixedSchedule();
	const member = await insertUser(t, "editor@ifinavet.no");
	await grantRole(t, member._id, "editor");
	const publish = () =>
		getRefusalMessage(
			asUser(t, member).mutation(api.admissions.mutations.publish, {
				periodId,
				expectedRevision: 1,
			}),
		);
	expect(await publish()).toContain("Unauthorized");
	await t.run((ctx) => ctx.db.delete(periodId));
	expect(await publish()).toContain("Unauthorized");
});

it("blocks publication when a draft candidate has since been rejected", async () => {
	const { adminClient, periodId, draft } = await createMixedSchedule();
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
	const { t, periodId, draft, draftId, first, adminClient } = await createMixedSchedule();
	await t.run((ctx) =>
		ctx.db.patch(draftId, { room: "Java", startAt: first.endAt, endAt: first.endAt + 900000 }),
	);
	await adminClient.mutation(api.admissions.board.assignRooms, {
		periodId,
		expectedRevision: 1,
		applicationIds: [draft],
		room: "Beta",
	});
	const next = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(next?.interviews.find((row) => row._id === draftId)?.room).toBe("Beta");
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
	const { t, periodId, applicationId, adminClient } = await createApplicationFixture({
		interviewStartAt: now,
	});
	const startAt = now + 86400000;
	await insertInterview(t, periodId, applicationId, { startAt, endAt: startAt + 900000 });
	await expect(
		adminClient.mutation(api.admissions.mutations.publish, { periodId, expectedRevision: 1 }),
	).rejects.toThrow("48 timer");
});

it("deliveryContext: rejected interviewee", async () => {
	const { t, periodId, applicationId, now } = await createApplicationFixture({
		status: "published",
	});
	const interviewId = await insertInterview(t, periodId, applicationId);
	const loadPublishContext = () =>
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
	expect(await loadPublishContext()).not.toBeNull();
	await t.run((ctx) => ctx.db.patch(applicationId, { decision: "rejected", decisionSentAt: now }));
	expect(await loadPublishContext()).toBeNull();
});

it("assignRooms: new recipient after preview", async () => {
	const { adminClient, draftId, assignment, t, now } = await createMixedSchedule();
	await t.run((ctx) => ctx.db.patch(draftId, { publishedAt: now }));
	await expect(adminClient.mutation(api.admissions.board.assignRooms, assignment)).rejects.toThrow(
		"Mottakerlisten",
	);
	expect((await t.run((ctx) => ctx.db.get(draftId)))?.room).toBe("Beta");
});

it("assignRooms: partial publication", async () => {
	const { t, adminClient, periodId, draft, draftId, assignment, now } = await createMixedSchedule();
	await t.run(async (ctx) => {
		await ctx.db.patch(draftId, { calendarEventId: "existing-event" });
		await stageOperation(ctx, {
			kind: "publish",
			periodId,
			applicationId: draft,
			interviewId: draftId,
			revision: 1,
			idempotencyKey: `publish:${draftId}:1`,
			state: "failed",
			dueAt: now,
		});
	});
	await expect(
		adminClient.mutation(api.admissions.board.assignRooms, { ...assignment, room: "Ada" }),
	).rejects.toThrow("publisering");
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.period.revision).toBe(1);
	expect(overview?.interviews.map((row) => row.room)).toEqual(["Beta", "Beta"]);
	expect(overview?.jobs.map((job) => job.state)).toEqual(["failed"]);
});

it.each(["address", "revision"])("assignRooms: changed %s", async (field) => {
	const { adminClient, t, applicant, applicationId, assignment, periodId } =
		await createMixedSchedule();
	await t.run(async (ctx) => {
		if (field === "address") await ctx.db.patch(applicant._id, { email: "new@example.test" });
		else await ctx.db.patch(applicationId, { revision: 2 });
	});
	await expect(adminClient.mutation(api.admissions.board.assignRooms, assignment)).rejects.toThrow(
		"Mottakerlisten",
	);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.jobs).toEqual([]);
	expect(overview?.interviews.map((row) => row.room)).toEqual(["Beta", "Beta"]);
});

it("assignRooms: queued recipient", async () => {
	const { adminClient, applicant, assignment, t, periodId } = await createMixedSchedule();
	await adminClient.mutation(api.admissions.board.assignRooms, assignment);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	const job = overview?.jobs.find((row) => row.kind === "publish");
	if (!job) throw new Error("Missing delivery");
	const operation = await loadOperationArgs(t, job.idempotencyKey);
	const current = internal.admissions.internal.operationIsCurrent;
	expect(await t.query(current, { operation })).toBe(true);
	await t.run((ctx) => ctx.db.patch(applicant._id, { email: "changed@example.test" }));
	await expect(t.query(current, { operation })).rejects.toThrow("Mottakeren er endret");
	await expect(
		t.action(internal.admissions.delivery.actions.execute, { operation }),
	).rejects.toThrow("Mottakeren er endret");
});
