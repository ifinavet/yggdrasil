import { expect, it } from "vitest";
import { admissionApplicationFixture, insertInterview } from "../../../test/admissions-fixtures";
import { insertStudent } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

it("reopening clears a previous rejection", async () => {
	const { t, adminClient, applicantClient, applicant, periodId } =
		await admissionApplicationFixture({}, { decision: "rejected", decisionAt: Date.now() });
	await insertStudent(t, applicant._id);
	const { revision } = await applicantClient.mutation(api.admissions.mutations.reopenApplication, {
		periodId,
		expectedRevision: 1,
	});
	await applicantClient.mutation(api.admissions.mutations.saveApplication, {
		periodId,
		expectedRevision: revision,
		submit: true,
		consent: true,
		group: "unsure",
		availability: [],
		about: "Edited",
		motivation: "Updated",
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.decision).toBe("pending");
	expect(overview?.candidates[0]?.decisionAt).toBeUndefined();
});

it("deliveryContext: pending rejection", async () => {
	const { t, adminClient, periodId, applicationId, now } = await admissionApplicationFixture();
	const interviewId = await insertInterview(t, periodId, applicationId, { publishedAt: now });
	const reminder = (kind: "remind_1d" | "remind_3d") =>
		t.query(internal.admissions.internal.deliveryContext, {
			operation: {
				kind,
				periodId,
				interviewId,
				applicationId,
				revision: 1,
				dueAt: now,
				idempotencyKey: kind,
			},
		});
	expect(await reminder("remind_3d")).not.toBeNull();
	await adminClient.mutation(api.admissions.mutations.setDecision, {
		applicationId,
		expectedRevision: 1,
		decision: "rejected",
	});
	expect(await reminder("remind_1d")).not.toBeNull();
	expect(await reminder("remind_3d")).not.toBeNull();
	await t.run((ctx) => ctx.db.patch(applicationId, { decisionQueuedAt: now }));
	expect(await reminder("remind_1d")).not.toBeNull();
	expect(await reminder("remind_3d")).not.toBeNull();
	await t.run((ctx) =>
		ctx.db.patch(applicationId, { decisionQueuedAt: undefined, decisionSentAt: now }),
	);
	expect(await reminder("remind_1d")).toBeNull();
	expect(await reminder("remind_3d")).toBeNull();
});

it("older dashboards must refresh before changing rounds", async () => {
	const { adminClient, applicantClient, periodId } = await admissionApplicationFixture();
	const request = { periodId, expectedRevision: 1, direction: "next" as const };
	await expect(
		applicantClient.mutation(api.admissions.board.changeRound, request),
	).rejects.toThrow();
	await expect(adminClient.mutation(api.admissions.board.changeRound, request)).rejects.toThrow(
		"Last inn siden på nytt",
	);
});

it("sent decisions stay locked", async () => {
	const { adminClient, applicationId } = await admissionApplicationFixture(
		{},
		{ decision: "rejected", decisionSentAt: Date.now() },
	);
	await expect(
		adminClient.mutation(api.admissions.mutations.setDecision, {
			applicationId,
			expectedRevision: 1,
			decision: "pending",
		}),
	).rejects.toThrow("Søknaden kan ikke vurderes nå");
});

it("keeps queued decisions intact during reopening and round reversal", async () => {
	const { t, applicantClient, adminClient, applicationId, periodId } =
		await admissionApplicationFixture({}, { decision: "rejected", decisionQueuedAt: Date.now() });
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			roundHistory: [{ decisions: [{ applicationId, decision: "pending" }] }],
		}),
	);
	await expect(
		applicantClient.mutation(api.admissions.mutations.reopenApplication, {
			periodId,
			expectedRevision: 1,
		}),
	).rejects.toThrow("kan ikke åpnes");
	await adminClient.mutation(api.admissions.board.changeRound, {
		periodId,
		expectedRevision: 1,
		direction: "previous",
		expectedCandidates: [{ applicationId, decisionRevision: 0 }],
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.decision).toBe("rejected");
});

it("a saved note returns the next revision and rejects a stale editor", async () => {
	const { adminClient, applicationId, periodId } = await admissionApplicationFixture();
	const save = (note: string, expectedRevision: number) =>
		adminClient.mutation(api.admissions.mutations.addNote, {
			applicationId,
			note,
			expectedRevision,
		});
	const saved = await save("First", 1);
	expect(saved.revision).toBe(2);
	await expect(save("Stale", 1)).rejects.toThrow("endret");
	await save("Updated", saved.revision);
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.notes).toBe("Updated");
});

it("rejects a stale shortlist even when the period revision has not changed", async () => {
	const { adminClient, applicationId, periodId } = await admissionApplicationFixture();
	await adminClient.mutation(api.admissions.mutations.setDecision, {
		applicationId,
		expectedRevision: 1,
		decision: "shortlist",
	});
	await expect(
		adminClient.mutation(api.admissions.board.changeRound, {
			periodId,
			expectedRevision: 1,
			direction: "next",
			expectedCandidates: [{ applicationId, decisionRevision: 0 }],
		}),
	).rejects.toThrow("Kandidatlisten er endret");
});

it("restoring a round cannot reinstate a rejection from a previous submission", async () => {
	const { t, applicant, applicantClient, adminClient, periodId, applicationId } =
		await admissionApplicationFixture({}, { decision: "rejected" });
	await insertStudent(t, applicant._id);
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			roundHistory: [{ decisions: [{ applicationId, decision: "rejected" }] }],
		}),
	);
	const { revision } = await applicantClient.mutation(api.admissions.mutations.reopenApplication, {
		periodId,
		expectedRevision: 1,
	});
	await applicantClient.mutation(api.admissions.mutations.saveApplication, {
		periodId,
		expectedRevision: revision,
		about: "New",
		motivation: "New motivation",
		group: "unsure",
		availability: [],
		consent: true,
		submit: true,
	});
	const before = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	await adminClient.mutation(api.admissions.board.changeRound, {
		periodId,
		expectedRevision: before?.period.revision ?? 0,
		direction: "previous",
		expectedCandidates: [{ applicationId, decisionRevision: 1 }],
	});
	const after = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(after?.candidates[0]?.decision).toBe("pending");
});

it("resubmitting an older reopened draft resets its stale decision", async () => {
	const { adminClient, applicantClient, applicant, t, periodId } =
		await admissionApplicationFixture(
			{},
			{
				status: "draft",
				decision: "rejected",
				decisionAt: Date.now(),
			},
		);
	await insertStudent(t, applicant._id);
	await applicantClient.mutation(api.admissions.mutations.saveApplication, {
		periodId,
		expectedRevision: 1,
		consent: true,
		submit: true,
		about: "New",
		motivation: "Revised",
		group: "unsure",
		availability: [],
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.decision).toBe("pending");
});

it.each([
	{ label: "queued", fields: { decisionQueuedAt: 1 }, visible: "pending" },
	{
		label: "sent",
		fields: { decisionSentAt: 1, offerStatus: "pending" as const },
		visible: "accepted",
	},
])("applicationContext: reopened draft, $label", async ({ fields, visible }) => {
	const { applicantClient, adminClient, periodId, now, t, applicant } =
		await admissionApplicationFixture({}, { status: "draft", decision: "accepted", ...fields });
	await insertStudent(t, applicant._id);
	const context = await applicantClient.query(api.admissions.queries.applicationContext, { now });
	expect(context?.application).toMatchObject({
		status: "draft",
		decision: visible,
		readOnly: true,
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates).toEqual([]);
	await expect(
		applicantClient.mutation(api.admissions.mutations.saveApplication, {
			periodId,
			expectedRevision: 1,
			submit: true,
			consent: true,
			group: "unsure",
			availability: [],
			about: "New",
			motivation: "Updated",
		}),
	).rejects.toThrow("Søknaden kan ikke endres");
	if (visible === "accepted") {
		await expect(
			applicantClient.mutation(api.admissions.mutations.respondToOffer, {
				periodId,
				expectedRevision: 1,
				accept: false,
			}),
		).resolves.toMatchObject({ offerStatus: "declined" });
	}
});

it("changeRound: cleared offer", async () => {
	const { t, adminClient, periodId, applicationId } = await admissionApplicationFixture();
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			roundHistory: [{ decisions: [{ applicationId, decision: "accepted" }] }],
		}),
	);
	await adminClient.mutation(api.admissions.board.changeRound, {
		periodId,
		expectedRevision: 1,
		direction: "previous",
		expectedCandidates: [{ applicationId, decisionRevision: 0 }],
	});
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.decision).toBe("pending");
});
