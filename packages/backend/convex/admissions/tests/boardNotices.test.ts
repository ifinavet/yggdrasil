import { countCloseBlockers } from "@workspace/shared/admissions";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { DAY_MS } from "@workspace/shared/time";
import { expect, it } from "vitest";
import {
	buildApplicationFields,
	createApplicationFixture,
	createPeriodFixture,
} from "../../../test/admissions-fixtures";
import { finishOperation } from "../../../test/admissions-workflow";
import { insertUser, type TestBackend } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

async function listAlertTexts(t: TestBackend) {
	const messages = await t.run((ctx) => ctx.db.query("slackSystemDeliveries").collect());
	for (const msg of messages) expect(msg.channel).toBe(SYSTEM_ALERTS_CHANNEL);
	return messages.map((m) => m.text);
}
it("only alerts once at the current application deadline, never after closing", async () => {
	const { t, periodId } = await createPeriodFixture();
	const args = {};
	const notify = () => t.mutation(internal.admissions.internal.notifyDeadline, args);
	await notify();
	expect(await listAlertTexts(t)).toEqual([]);
	await t.run((ctx) => ctx.db.patch(periodId, { applicationEndAt: Date.now() - 1 }));
	await notify();
	await notify();
	expect(await listAlertTexts(t)).toHaveLength(1);
	expect((await listAlertTexts(t))[0]).toContain("Søknadsfristen er ute");
	expect((await listAlertTexts(t))[0]).toContain("/organization?tab=admissions");
	const closingFixture = await createPeriodFixture({
		status: "closing",
		applicationEndAt: Date.now() - 1,
	});
	await closingFixture.t.mutation(internal.admissions.internal.notifyDeadline, {});
	expect(await listAlertTexts(closingFixture.t)).toEqual([]);
});

async function createClosedIntake(ready: boolean, second = false) {
	const { t, periodId, adminClient } = await createPeriodFixture();
	async function addMember(name: string, provisioned: boolean) {
		const user = await insertUser(t, `${name}@uio.no`);
		return t.run(async (ctx) => {
			await ctx.db.insert(
				"admissionApplications",
				buildApplicationFields(periodId, user._id, {
					decision: "accepted",
					offerStatus: "accepted",
					decisionSentAt: 1,
					onboardingStartedAt: 2,
					reviewedWorkspaceEmail: `${name}@ifinavet.no`,
				}),
			);
			return ctx.db.insert("memberAccounts", {
				firstName: "Private",
				lastName: "Member",
				userId: user._id,
				workspaceEmail: `${name}-renamed@ifinavet.no`,
				stage: "active",
				google: provisioned ? "created" : "pending",
				welcomeSentAt: provisioned ? 1 : undefined,
				updatedAt: 1,
			});
		});
	}
	const accountId = await addMember("ready", ready);
	const secondId = second ? await addMember("other", false) : undefined;
	for (const offerStatus of ["expired", "declined", "pending"] as const) {
		const offeree = await insertUser(t, `${offerStatus}@uio.no`);
		await t.run((ctx) =>
			ctx.db.insert(
				"admissionApplications",
				buildApplicationFields(periodId, offeree._id, {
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
		expectedReview: overview.closeReview,
		expectedCounts: countCloseBlockers(overview.candidates, [], Date.now()),
	});
	expect(await listAlertTexts(t)).toEqual([]);
	await finishOperation(t, `close-archive:${periodId}`);
	return { t, periodId, accountId, secondId };
}
it("announces final cleanup and the ready account count without exposing applicants", async () => {
	const { t, periodId } = await createClosedIntake(true);
	await t.mutation(internal.admissions.internal.purgeBatch, { periodId });
	const messages = await listAlertTexts(t);
	expect(messages).toHaveLength(2);
	expect(messages.join(" ")).toContain("Opptaket er avsluttet");
	expect(messages.join(" ")).toContain("2 tilbud uten svar");
	expect(messages.join(" ")).toContain("1 konto ble satt opp");
	expect(messages.join(" ")).toContain("/organization");
	expect(messages.join(" ")).not.toMatch(/Private|ready@|@uio|@ifinavet/);
	expect(await t.run((ctx) => ctx.db.query("memberAccounts").collect())).toHaveLength(1);
	expect(await t.run((ctx) => ctx.db.query("admissionApplications").collect())).toHaveLength(0);
});
it("an in-flight account is not ready until provisioning completes, even after cleanup", async () => {
	const { t, accountId } = await createClosedIntake(false);
	expect((await listAlertTexts(t)).join(" ")).not.toMatch(/1 konto er klar|1 konto ble satt opp/);
	expect((await listAlertTexts(t)).join(" ")).toContain("må følges opp");
	const complete = () =>
		t.mutation(internal.iam.internal.recordProvisioned, {
			accountId,
			google: "created",
			welcomeSent: true,
		});
	await complete();
	await complete();
	expect((await listAlertTexts(t)).filter((m) => m.includes("1 konto ble satt opp"))).toHaveLength(
		1,
	);
});

it("finishAccountNotice: offboarding during provisioning", async () => {
	const { t, accountId, secondId } = await createClosedIntake(true, true);
	if (!secondId) throw new Error("Missing second account");
	await t.run((ctx) => ctx.db.patch(accountId, { stage: "offboarding" }));
	await t.mutation(internal.iam.internal.recordOffboarded, { accountId, google: "suspended" });
	expect((await t.run((ctx) => ctx.db.get(accountId)))?.stage).toBe("offboarded");
	await t.mutation(internal.iam.internal.recordProvisioned, {
		accountId: secondId,
		google: "created",
		welcomeSent: true,
	});
	const messages = await listAlertTexts(t);
	expect(messages.filter((text) => text.includes("2 kontoer ble satt opp"))).toHaveLength(1);
	expect(messages.join(" ")).not.toContain("kontoer er klare");
});

it("suppresses an outdated follow-up when the remaining account becomes ready before Slack delivery", async () => {
	const { t, accountId } = await createClosedIntake(false);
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
	const { t, periodId } = await createApplicationFixture(
		{ applicationEndAt: Date.now() - DAY_MS, retentionAt: Date.now() + 10000 },
		{ decision: "accepted", offerStatus: "expired", decisionSentAt: 1 },
	);
	for (let i = 0; i < 2; i++) await t.mutation(internal.admissions.internal.notifyDeadline, {});
	const notices = await listAlertTexts(t);
	expect(notices.filter((text) => text.includes("slettes automatisk"))).toHaveLength(1);
	expect((await t.run((ctx) => ctx.db.get(periodId)))?.deletedAt).toBeUndefined();
});

it("drops stale reminders when the board changes dates before delivery", async () => {
	const { t, periodId } = await createPeriodFixture({ applicationEndAt: Date.now() - 1000 });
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
