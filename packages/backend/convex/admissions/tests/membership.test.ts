import { expect, it, vi } from "vitest";
import { admissionPeriodFixture } from "../../../test/admissions-fixtures";
import { internal } from "../../_generated/api";
import { ensureAdmissionsChannel, type Slack } from "../delivery/slack";

it("stores bounded Slack-managed ids only for the current open period revision", async () => {
	const { t, periodId } = await admissionPeriodFixture();
	const args = { periodId, expectedRevision: 1, memberIds: ["U-old", "U-old"] };

	await t.mutation(internal.admissions.internal.saveSlackManagedMembers, args);
	await expect(t.run((ctx) => ctx.db.get(periodId))).resolves.toMatchObject({
		slackManagedMemberIds: ["U-old"],
	});
	await expect(
		t.mutation(internal.admissions.internal.saveSlackManagedMembers, {
			...args,
			expectedRevision: 2,
		}),
	).rejects.toThrow(/endret/i);
	await expect(
		t.mutation(internal.admissions.internal.saveSlackManagedMembers, {
			...args,
			memberIds: Array.from({ length: 1001 }, (_, index) => `U-${index}`),
		}),
	).rejects.toThrow(/medlemslisten/i);
});

it("allows an already-running close notice to persist Slack membership before archival", async () => {
	const { t, periodId } = await admissionPeriodFixture({ status: "closing", revision: 2 });

	await expect(
		t.mutation(internal.admissions.internal.saveSlackManagedMembers, {
			periodId,
			expectedRevision: 1,
			memberIds: ["U-interviewer"],
		}),
	).resolves.toBeNull();
	await expect(t.run((ctx) => ctx.db.get(periodId))).resolves.toMatchObject({
		slackManagedMemberIds: ["U-interviewer"],
	});
});

it("keeps syncing interviewers when an archived channel has retained a long member history", async () => {
	const { t, periodId } = await admissionPeriodFixture();
	const history = Array.from({ length: 60 }, (_, index) => `U-${index}`);
	await t.run((ctx) =>
		ctx.db.patch(periodId, {
			applicationStartAt: Date.UTC(2026, 6, 28),
			slackManagedMemberIds: history,
		}),
	);
	const period = await t.run((ctx) => ctx.db.get(periodId));
	if (!period) throw new Error("Missing period");
	const slack = {
		findOwnedPrivateChannels: vi.fn().mockResolvedValue(["archived", "active"]),
		channelInfo: vi.fn(async (channel: string) => ({
			is_archived: channel === "archived",
			purpose: { value: `admissions:${periodId}` },
		})),
		lookupByEmail: vi.fn().mockResolvedValue("U-new"),
		reconcileChannelMembers: vi.fn(
			async (
				_channel: string,
				desired: string[],
				_managed: string[],
				persist: (users: string[]) => Promise<unknown>,
			) => persist(desired),
		),
	} as unknown as Slack;

	await ensureAdmissionsChannel(slack, period, [{ email: "new@example.test" }], (memberIds) =>
		t.mutation(internal.admissions.internal.saveSlackManagedMembers, {
			periodId,
			expectedRevision: period.revision,
			memberIds,
		}),
	);

	await expect(t.run((ctx) => ctx.db.get(periodId))).resolves.toMatchObject({
		slackManagedMemberIds: [...history, "U-new"],
	});
});
