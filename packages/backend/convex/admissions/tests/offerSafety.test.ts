import { afterEach, expect, it, vi } from "vitest";
import {
	buildApplicationFields,
	createApplicationFixture,
	insertInternalGroup,
} from "../../../test/admissions-fixtures";
import { finishOperation, loadOperationArgs } from "../../../test/admissions-workflow";
import { insertUser } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import { trackedEmail } from "../../lib/trackedEmail";

afterEach(() => {
	vi.unstubAllEnvs();
});
async function createOfferFixture() {
	vi.stubEnv("GOOGLE_WORKSPACE_ADMIN_EMAIL", "admin@ifinavet.no");
	const fixture = await createApplicationFixture();
	const reviewedGroupId = await insertInternalGroup(fixture.t);
	const offer = {
		applicationId: fixture.applicationId,
		expectedRevision: 1,
		decision: "accepted" as const,
		reviewedWorkspaceEmail: "candidate@ifinavet.no",
		reviewedGroupId,
	};
	return { ...fixture, offer };
}
const decide = api.admissions.mutations.setDecision;
const send = api.admissions.mutations.sendDecision;
const recipient = "applicant@uio.no";

it("blocks another identity at review and rechecks before sending", async () => {
	const { offer, t, adminClient, applicationId } = await createOfferFixture();
	await insertUser(t, "unrelated@ifinavet.no");
	await expect(
		adminClient.mutation(decide, { ...offer, reviewedWorkspaceEmail: "unrelated@ifinavet.no" }),
	).rejects.toThrow("annen");
	await adminClient.mutation(decide, offer);
	await insertUser(t, offer.reviewedWorkspaceEmail);
	await expect(
		adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient }),
	).rejects.toThrow("annen");
	expect(await t.run((ctx) => ctx.db.query("admissionWorkflows").collect())).toEqual([]);
});

it("reserves a normalized address until another candidate's offer is released", async () => {
	const { offer, t, periodId, adminClient } = await createOfferFixture();
	const secondApplicant = await insertUser(t, "second@uio.no");
	const applicationId = await t.run((ctx) =>
		ctx.db.insert("admissionApplications", buildApplicationFields(periodId, secondApplicant._id)),
	);
	await adminClient.mutation(decide, offer);
	await expect(
		adminClient.mutation(decide, {
			...offer,
			applicationId,
			reviewedWorkspaceEmail: "Candidate@ifinavet.no",
		}),
	).rejects.toThrow("tilbud");
	await adminClient.mutation(decide, {
		decision: "pending",
		applicationId: offer.applicationId,
		expectedRevision: 2,
	});
	await adminClient.mutation(decide, { ...offer, applicationId });
});
it("preserves the reviewed deadline through deferred delivery and rejects unsafe dates", async () => {
	const { offer, t, applicationId, adminClient, now } = await createOfferFixture();
	for (const offerDeadline of [now - 10, now + 30 * 86400000, Number.NaN]) {
		await expect(adminClient.mutation(decide, { ...offer, offerDeadline })).rejects.toThrow(
			"Svarfristen",
		);
	}
	const offerDeadline = now + 3 * 86400000;
	await adminClient.mutation(decide, { ...offer, offerDeadline });
	await adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient });
	await finishOperation(t, `decision:${applicationId}:1`);
	expect(await t.run((ctx) => ctx.db.get(applicationId))).toMatchObject({
		offerStatus: "pending",
		offerDeadline,
	});
});

it("keeps delivery history and account progress private to the board", async () => {
	const { t, periodId, applicationId, applicant, adminClient, applicantClient } =
		await createApplicationFixture(
			{},
			{
				decision: "accepted",
				offerStatus: "accepted",
				onboardingStartedAt: Date.now(),
				reviewedWorkspaceEmail: "member@ifinavet.no",
			},
		);
	await t.run(async (ctx) => {
		await ctx.db.insert("admissionDeliveries", {
			kind: "offer",
			periodId,
			applicationId,
			emailId: "private-provider-id",
			status: "delivered",
			idempotencyKey: "offer",
		});
		await ctx.db.insert("memberAccounts", {
			userId: applicant._id,
			firstName: "Test",
			lastName: "Applicant",
			stage: "active",
			workspaceEmail: "member@ifinavet.no",
			google: "existing",
			updatedAt: Date.now(),
			welcomeSentAt: 123,
		});
	});
	await expect(
		applicantClient.query(api.admissions.queries.candidateProgress, { applicationId }),
	).rejects.toThrow();
	const progress = await adminClient.query(api.admissions.queries.candidateProgress, {
		applicationId,
	});
	expect(progress).toMatchObject({
		account: { stage: "active", welcomeSentAt: 123 },
		messages: [{ kind: "offer", status: "delivered" }],
	});
	expect(JSON.stringify(progress)).not.toContain("private-provider-id");
});
it("expires a delayed offer before delivery and allows the board to correct it", async () => {
	const { adminClient, t, offer, applicationId } = await createOfferFixture();
	await adminClient.mutation(decide, offer);
	expect((await t.run((ctx) => ctx.db.get(applicationId)))?.offerDeadline).toEqual(
		expect.any(Number),
	);
	await adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient });
	await t.run((ctx) => ctx.db.patch(applicationId, { offerDeadline: Date.now() - 1 }));
	const operation = await loadOperationArgs(t, `decision:${applicationId}:1`);
	const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
	try {
		await t.action(internal.admissions.delivery.actions.execute, { operation });
		expect(mail).not.toHaveBeenCalled();
		const app = await t.run((ctx) => ctx.db.get(applicationId));
		expect(app?.decisionSentAt).toBeUndefined();
		expect(app?.decisionQueuedAt).toBeUndefined();
		await adminClient.mutation(decide, { ...offer, expectedRevision: 3 });
	} finally {
		mail.mockRestore();
	}
});

it("provisions one unassigned member without silently choosing an applicant preference", async () => {
	const { adminClient, applicantClient, t, applicationId, periodId, offer } =
		await createOfferFixture();
	await t.run((ctx) => ctx.db.patch(applicationId, { group: offer.reviewedGroupId }));
	await adminClient.mutation(decide, { ...offer, reviewedGroupId: undefined });
	const app = await t.run((ctx) => ctx.db.get(applicationId));
	expect(app?.reviewedGroupId).toBeUndefined();
	const preview = await adminClient.action(api.admissions.delivery.actions.preview, {
		applicationId,
		expectedRevision: 2,
		kind: "decision",
	});
	expect(preview.html).toContain("plass i Navet.");
	expect(preview.html).not.toContain("Navet i Navet");
	await adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient });
	await finishOperation(t, `decision:${applicationId}:1`);
	const sent = await t.run((ctx) => ctx.db.get(applicationId));
	if (!sent) throw new Error("Missing offer");
	const args = { periodId, expectedRevision: sent.revision, accept: true };
	await applicantClient.mutation(api.admissions.mutations.respondToOffer, args);
	await applicantClient.mutation(api.admissions.mutations.respondToOffer, args);
	const accounts = await t.run((ctx) => ctx.db.query("memberAccounts").collect());
	expect(accounts).toHaveLength(1);
	expect(accounts[0]).toMatchObject({
		workspaceEmail: offer.reviewedWorkspaceEmail,
		stage: "active",
	});
	expect(accounts[0]).not.toHaveProperty("groupId");
	const member = await t.run((ctx) => ctx.db.query("internals").first());
	expect(member).toMatchObject({ userId: sent.userId });
	expect(member).not.toHaveProperty("groupId");
});
it("rejects stale group IDs even when the field is optional", async () => {
	const { adminClient, t, offer } = await createOfferFixture();
	await t.run((ctx) => ctx.db.delete(offer.reviewedGroupId));
	await expect(adminClient.mutation(decide, offer)).rejects.toThrow("arbeidsgruppen");
});

it("names the offered group from its reference", async () => {
	const { adminClient, applicantClient, t, periodId, applicationId, offer } =
		await createOfferFixture();
	await adminClient.mutation(decide, offer);
	const stored = await t.run((ctx) => ctx.db.get(applicationId));
	expect(stored).toMatchObject({ reviewedGroupId: offer.reviewedGroupId });
	expect(stored).not.toHaveProperty("reviewedGroup");
	const group = await t.run((ctx) => ctx.db.get(offer.reviewedGroupId));

	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.candidates[0]?.reviewedGroup).toBe(group?.name);

	await t.run((ctx) => ctx.db.patch(applicationId, { decisionSentAt: Date.now() }));
	const view = await applicantClient.query(api.admissions.queries.applicationContext, {
		now: Date.now(),
	});
	expect(view?.application?.offerGroup).toBe(group?.name);
});

it("names the offered group in the sent email", async () => {
	const { adminClient, t, applicationId, offer } = await createOfferFixture();
	await adminClient.mutation(decide, offer);
	await adminClient.mutation(send, { applicationId, expectedRevision: 2, recipient });
	const operation = await loadOperationArgs(t, `decision:${applicationId}:1`);
	const group = await t.run((ctx) => ctx.db.get(offer.reviewedGroupId));
	const mail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
	try {
		await t.action(internal.admissions.delivery.actions.execute, { operation });
		expect(mail).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				to: recipient,
				html: expect.stringContaining(`${group?.name} i Navet`),
			}),
		);
	} finally {
		mail.mockRestore();
	}
});
