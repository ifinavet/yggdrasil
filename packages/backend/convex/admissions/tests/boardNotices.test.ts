import { closeCounts } from "@workspace/shared/admissions";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { expect, it } from "vitest";
import {
	admissionApplicationFixture,
	admissionPeriodFixture,
	applicationFields,
} from "../../../test/admissions-fixtures";
import { finishOperation } from "../../../test/admissions-workflow";
import { insertUser, type TestBackend } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import { DAY_MS } from "../rules";

async function alerts(t: TestBackend) {
	const messages = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
	for (const msg of messages) expect(msg.channel).toBe(SYSTEM_ALERTS_CHANNEL);
	return messages.map((m) => m.text);
}
it("only alerts once at the current application deadline, never after closing", async () => {
	const { t, periodId } = await admissionPeriodFixture();
	const args = {};
	const notify = () => t.mutation(internal.admissions.internal.notifyDeadline, args);
	await notify();
	expect(await alerts(t)).toEqual([]);
	await t.run((ctx) => ctx.db.patch(periodId, { applicationEndAt: Date.now() - 1 }));
	await notify();
	await notify();
	expect(await alerts(t)).toHaveLength(1);
	expect((await alerts(t))[0]).toContain("Søknadsfristen er ute");
	expect((await alerts(t))[0]).toContain("/admissions");
	const other = await admissionPeriodFixture({
		status: "closing",
		applicationEndAt: Date.now() - 1,
	});
	await other.t.mutation(internal.admissions.internal.notifyDeadline, {});
	expect(await alerts(other.t)).toEqual([]);
});

async function closedIntake(ready: boolean) {
	const { t, periodId, applicant, adminClient } = await admissionApplicationFixture(
		{},
		{
			decision: "accepted",
			offerStatus: "accepted",
			decisionSentAt: 1,
			onboardingStartedAt: 2,
			reviewedWorkspaceEmail: "ready@ifinavet.no",
		},
	);
	const accountId = await t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			firstName: "Private",
			lastName: "Member",
			userId: applicant._id,
			workspaceEmail: "renamed@ifinavet.no",
			group: "",
			stage: "active",
			google: ready ? "created" : "pending",
			welcomeSentAt: ready ? 1 : undefined,
			updatedAt: 1,
		}),
	);
	for (const offerStatus of ["expired", "declined", "pending"] as const) {
		const other = await insertUser(t, `${offerStatus}@uio.no`);
		await t.run((ctx) =>
			ctx.db.insert(
				"admissionApplications",
				applicationFields(periodId, other._id, {
					decision: "accepted",
					decisionSentAt: 1,
					offerStatus,
				}),
			),
		);
	}
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	if (!overview) throw new Error("Missing period");
	await adminClient.mutation(api.admissions.mutations.closePeriod, {
		periodId,
		force: true,
		expectedCounts: closeCounts(overview.candidates, [], Date.now()),
	});
	expect(await alerts(t)).toEqual([]);
	await finishOperation(t, `close-archive:${periodId}`);
	return { t, periodId, accountId };
}
it("announces final cleanup and the ready account count without exposing applicants", async () => {
	const { t, periodId } = await closedIntake(true);
	await t.mutation(internal.admissions.internal.purgeBatch, { periodId });
	const messages = await alerts(t);
	expect(messages).toHaveLength(2);
	expect(messages.join(" ")).toContain("Opptaket er avsluttet");
	expect(messages.join(" ")).toContain("2 tilbud uten svar");
	expect(messages.join(" ")).toContain("1 konto er klar");
	expect(messages.join(" ")).toContain("/organization");
	expect(messages.join(" ")).not.toMatch(/Private|ready@|@uio/);
	expect(await t.run((ctx) => ctx.db.query("memberAccounts").collect())).toHaveLength(1);
	expect(await t.run((ctx) => ctx.db.query("admissionApplications").collect())).toHaveLength(0);
});
it("an in-flight account is not ready until provisioning completes, even after cleanup", async () => {
	const { t, accountId } = await closedIntake(false);
	expect((await alerts(t)).join(" ")).not.toContain("1 konto er klar");
	expect((await alerts(t)).join(" ")).toContain("må følges opp");
	const complete = () =>
		t.mutation(internal.iam.internal.recordProvisioned, {
			accountId,
			google: "created",
			welcomeSent: true,
		});
	await complete();
	await complete();
	expect((await alerts(t)).filter((m) => m.includes("1 konto er klar"))).toHaveLength(1);
});

it("suppresses an outdated follow-up when the remaining account becomes ready before Slack delivery", async () => {
	const { t, accountId } = await closedIntake(false);
	const notice = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
	const followup = notice.find((msg) => msg.text.includes("må følges opp"));
	if (!followup) throw new Error("Missing follow-up");
	await t.mutation(internal.iam.internal.recordProvisioned, {
		accountId,
		google: "existing",
		welcomeSent: true,
	});
	expect(
		await t.mutation(internal.iam.notifications.claim, { id: followup._id, token: "test" }),
	).toBeNull();
	expect((await t.run((ctx) => ctx.db.get(followup._id)))?.status).toBe("cancelled");
	expect((await t.run((ctx) => ctx.db.get(accountId)))?.pendingAdmissionNotice).toBeUndefined();
});

it("warns the board while names are still available before automatic deletion", async () => {
	const { t, periodId } = await admissionApplicationFixture(
		{ applicationEndAt: Date.now() - DAY_MS, retentionAt: Date.now() + 10000 },
		{ decision: "accepted", offerStatus: "expired", decisionSentAt: 1 },
	);
	for (let i = 0; i < 2; i++) await t.mutation(internal.admissions.internal.notifyDeadline, {});
	const notices = await alerts(t);
	expect(notices.filter((text) => text.includes("slettes automatisk"))).toHaveLength(1);
	expect((await t.run((ctx) => ctx.db.get(periodId)))?.deletedAt).toBeUndefined();
});

it("drops stale reminders when the board changes dates before delivery", async () => {
	const { t, periodId } = await admissionPeriodFixture({ applicationEndAt: Date.now() - 1000 });
	const notify = () => t.mutation(internal.admissions.internal.notifyDeadline, {});
	await notify();
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			applicationEndAt: Date.now() - 2 * DAY_MS,
			retentionAt: Date.now() + 10000,
		}),
	);
	await notify();
	await t.run((ctx) => ctx.db.patch(periodId, { retentionAt: Date.now() + 3 * DAY_MS }));
	const notices = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
	expect(notices).toHaveLength(2);
	for (const notice of notices) {
		expect(
			await t.mutation(internal.iam.notifications.claim, { id: notice._id, token: "late" }),
		).toBeNull();
	}
});
