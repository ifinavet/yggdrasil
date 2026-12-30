import { buildAdmissionsChannelNames } from "@workspace/shared/slack/channels";
import { afterEach, describe, expect, it, vi } from "vitest";
import { postSlackNotice } from "../../../iam/slack";
import { archiveAdmissionsChannel, ensureAdmissionsChannel, type Slack } from "../slack";

const period = {
	_id: "admissions-id",
	_creationTime: 1,
	title: "Høst 2026",
	applicationStartAt: Date.parse("2026-08-15T00:00:00Z"),
	slackManagedMemberIds: ["U-old"],
} as Parameters<typeof archiveAdmissionsChannel>[1];

function fakeSlack(overrides: Partial<Slack> = {}) {
	return {
		ensurePrivateChannel: vi.fn().mockResolvedValue("channel-id"),
		loadChannelInfo: vi.fn().mockResolvedValue({ purpose: { value: "admissions:admissions-id" } }),
		setChannelPurpose: vi.fn().mockResolvedValue(undefined),
		lookupByEmail: vi.fn(async (email: string) =>
			email.startsWith("missing") ? null : `U-${email}`,
		),
		reconcileChannelMembers: vi.fn().mockResolvedValue(undefined),
		hasMessage: vi.fn().mockResolvedValue(false),
		postMessage: vi.fn().mockResolvedValue(undefined),
		archiveChannel: vi.fn().mockResolvedValue(undefined),
		findOwnedPrivateChannels: vi.fn().mockResolvedValue(["channel-id"]),
		...overrides,
	} as unknown as Slack;
}

afterEach(() => vi.restoreAllMocks());

describe("admissions Slack delivery", () => {
	it("creates a period channel and invites every interviewer by workspace email", async () => {
		const slack = fakeSlack();
		await expect(
			ensureAdmissionsChannel(
				slack,
				period,
				[{ email: "one@example.test" }, { email: "two@example.test" }],
				vi.fn(),
			),
		).resolves.toBe("channel-id");
		expect(slack.loadChannelInfo).toHaveBeenCalledWith("channel-id");
		expect(slack.ensurePrivateChannel).toHaveBeenCalledWith(
			"h26-opptak",
			"admissions:admissions-id",
			expect.stringContaining("admissions-id"),
		);
		expect(slack.reconcileChannelMembers).toHaveBeenCalledWith(
			"channel-id",
			["U-one@example.test", "U-two@example.test"],
			["U-old"],
			expect.any(Function),
			true,
		);
	});

	it("persists managed membership before and after reconciliation", async () => {
		const persistManagedMembers = vi.fn().mockResolvedValue(undefined);
		const slack = fakeSlack({
			reconcileChannelMembers: vi.fn(async (_channel, desired, managed, persist) => {
				await persist([...managed, ...desired]);
				await persist(desired);
			}),
		});
		await ensureAdmissionsChannel(
			slack,
			period,
			[{ email: "new@example.test" }],
			persistManagedMembers,
		);
		expect(slack.reconcileChannelMembers).toHaveBeenCalledWith(
			"channel-id",
			["U-new@example.test"],
			["U-old"],
			persistManagedMembers,
			true,
		);
		expect(persistManagedMembers).toHaveBeenNthCalledWith(1, ["U-old", "U-new@example.test"]);
		expect(persistManagedMembers).toHaveBeenNthCalledWith(2, ["U-new@example.test"]);
	});

	it("fails visibly instead of leaving a selected interviewer out of the channel", async () => {
		const slack = fakeSlack();
		await expect(
			ensureAdmissionsChannel(slack, period, [{ email: "missing@example.test" }], vi.fn()),
		).rejects.toThrow("mangler en aktiv Slack-konto");
		expect(slack.reconcileChannelMembers).not.toHaveBeenCalled();
	});

	it("uses the durable notice key to avoid duplicates and surfaces provider failures for retry", async () => {
		const slack = fakeSlack();
		vi.mocked(slack.hasMessage).mockResolvedValueOnce(true);
		await postSlackNotice(slack, "channel-id", "offer-declined:one", 10, "Tilbud avslått");
		expect(slack.postMessage).not.toHaveBeenCalled();

		vi.mocked(slack.postMessage).mockRejectedValueOnce(new Error("Slack unavailable"));
		await expect(
			postSlackNotice(slack, "channel-id", "offer-declined:two", 10, "Tilbud avslått"),
		).rejects.toThrow("Slack unavailable");
	});

	it("keeps offer-declined notices free of applicant notes and answers", async () => {
		const slack = fakeSlack();
		const notice = "En søker takket nei til tilbudet. Kandidaten er tilgjengelig for ny vurdering.";
		await postSlackNotice(slack, "channel-id", "offer-declined:one", 10, notice);
		expect(slack.postMessage).toHaveBeenCalledWith(
			"channel-id",
			notice,
			"offer-declined:one",
			true,
		);
		expect(notice).not.toContain("motivasjon");
		expect(notice).not.toContain("private notes");
	});

	it("finds the period channel by identity and uses the shared archive operation", async () => {
		const slack = fakeSlack();
		await archiveAdmissionsChannel(slack, period);
		expect(slack.findOwnedPrivateChannels).toHaveBeenCalledWith(
			["h26-opptak", "h26-opptak-admissions-id"],
			"admissions:admissions-id",
		);
		expect(slack.archiveChannel).toHaveBeenCalledWith("channel-id");
	});

	it.each(["existing", "missing"])("July sync: %s", async (state) => {
		const slack = fakeSlack({
			findOwnedPrivateChannels: vi
				.fn()
				.mockResolvedValue(state === "existing" ? ["legacy-id"] : []),
		});
		const july = { ...period, applicationStartAt: Date.parse("2026-07-31T21:59:59Z") };
		const channel = await ensureAdmissionsChannel(slack, july, [], vi.fn());
		expect(slack.findOwnedPrivateChannels).toHaveBeenCalledWith(
			["v26-opptak", "v26-opptak-admissions-id", "h26-opptak", "h26-opptak-admissions-id"],
			"admissions:admissions-id",
		);
		expect(channel).toBe(state === "existing" ? "legacy-id" : "channel-id");
		expect(slack.ensurePrivateChannel).toHaveBeenCalledTimes(state === "existing" ? 0 : 1);
	});

	it("legacy July channel", async () => {
		const slack = fakeSlack();
		await archiveAdmissionsChannel(slack, {
			...period,
			applicationStartAt: Date.parse("2026-06-30T22:00:00Z"),
		});
		expect(slack.findOwnedPrivateChannels).toHaveBeenCalledWith(
			["v26-opptak", "v26-opptak-admissions-id", "h26-opptak", "h26-opptak-admissions-id"],
			"admissions:admissions-id",
		);
		expect(slack.archiveChannel).toHaveBeenCalledWith("channel-id");
	});

	describe("when the old and the new July channel both exist", () => {
		const july = { ...period, applicationStartAt: Date.parse("2026-07-15T00:00:00Z") };
		const duplicateChannelOverrides = {
			findOwnedPrivateChannels: vi.fn().mockResolvedValue(["new-id", "old-id"]),
		};

		it("archives both", async () => {
			const slack = fakeSlack(duplicateChannelOverrides);
			await archiveAdmissionsChannel(slack, july);
			expect(vi.mocked(slack.archiveChannel).mock.calls).toEqual([["new-id"], ["old-id"]]);
		});

		it("updates members in both and forgets removed members only after the last", async () => {
			const persistManagedMembers = vi.fn().mockResolvedValue(undefined);
			const slack = fakeSlack({
				...duplicateChannelOverrides,
				reconcileChannelMembers: vi.fn(async (_channel, desired, _managed, persist) => {
					await persist(desired);
				}),
			});
			await expect(
				ensureAdmissionsChannel(
					slack,
					july,
					[{ email: "new@example.test" }],
					persistManagedMembers,
				),
			).resolves.toBe("new-id");
			expect(
				vi
					.mocked(slack.reconcileChannelMembers)
					.mock.calls.map(([channel, , managed]) => [channel, managed]),
			).toEqual([
				["new-id", ["U-old"]],
				["old-id", ["U-old"]],
			]);
			expect(persistManagedMembers.mock.calls).toEqual([
				[["U-old", "U-new@example.test"]],
				[["U-new@example.test"]],
			]);
		});

		it("uses the active channel when the other is already archived", async () => {
			const slack = fakeSlack({
				...duplicateChannelOverrides,
				loadChannelInfo: vi.fn(async (channel) => ({
					name: channel,
					is_archived: channel === "new-id",
					purpose: { value: "admissions:admissions-id" },
				})),
			});
			await expect(ensureAdmissionsChannel(slack, july, [], vi.fn())).resolves.toBe("old-id");
			expect(slack.reconcileChannelMembers).toHaveBeenCalledTimes(1);
		});

		it("remembers removed members while an archived channel still has them", async () => {
			const persistManagedMembers = vi.fn().mockResolvedValue(undefined);
			const slack = fakeSlack({
				...duplicateChannelOverrides,
				loadChannelInfo: vi.fn(async (channel) => ({
					name: channel,
					is_archived: channel === "old-id",
					purpose: { value: "admissions:admissions-id" },
				})),
				reconcileChannelMembers: vi.fn(async (_channel, desired, _managed, persist) => {
					await persist(desired);
				}),
			});
			await ensureAdmissionsChannel(
				slack,
				july,
				[{ email: "new@example.test" }],
				persistManagedMembers,
			);
			expect(persistManagedMembers.mock.calls).toEqual([[["U-old", "U-new@example.test"]]]);
		});
	});

	it("does not create or archive a missing period channel", async () => {
		const slack = fakeSlack({ findOwnedPrivateChannels: vi.fn().mockResolvedValue([]) });
		await archiveAdmissionsChannel(slack, period);
		expect(slack.ensurePrivateChannel).not.toHaveBeenCalled();
		expect(slack.archiveChannel).not.toHaveBeenCalled();
	});
});

it.each([
	["2026-07-31T21:59:59Z", "v26-opptak"],
	["2026-07-31T22:00:00Z", "h26-opptak"],
	["2026-12-31T23:00:00Z", "v27-opptak"],
])("names channels using the Oslo semester boundary at %s", (date, name) => {
	expect(buildAdmissionsChannelNames(Date.parse(date), "period-id")).toEqual({
		name,
		fallbackName: `${name}-period-id`,
	});
});
