import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertEvent,
	insertInternal,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { AccessRole } from "../auth/accessRights";

const { overview, drawWinner } = api.feedback.draw;
const autumn = { semester: "høst", year: 2026 } as const;

async function createDrawTester() {
	const { t, companyId } = await setup();
	const admin = await insertUser(t, "admin@example.test");
	await grantRole(t, admin._id, "admin");

	const createClosedCampaign = async (start: string) => {
		const eventStart = Date.parse(start);
		const eventId = await insertEvent(t, companyId, { eventStart });
		const campaignId = await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "closed",
				opensAt: eventStart,
				closesAt: eventStart,
				generation: 1,
			}),
		);
		return { eventId, campaignId };
	};
	const invite = (
		campaignId: Id<"feedbackCampaigns">,
		userId: Id<"users"> | undefined,
		responded = true,
	) =>
		t.run((ctx) =>
			ctx.db.insert("feedbackInvites", {
				campaignId,
				userId,
				responded,
				bounced: false,
				complained: false,
				delivered: true,
				sent: true,
			}),
		);
	const createMemberAccount = (fields: Partial<Doc<"memberAccounts">>) =>
		t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				workspaceEmail: "member@ifinavet.test",
				stage: "active",
				google: "existing",
				updatedAt: 0,
				...fields,
			}),
		);
	const loadCandidateUsernames = async (
		semester: { semester: "vår" | "høst"; year: number } = autumn,
	) =>
		(await asUser(t, admin).query(overview, semester)).candidates.map(({ username }) => username);

	return {
		t,
		companyId,
		admin,
		createClosedCampaign,
		invite,
		createMemberAccount,
		loadCandidateUsernames,
	};
}

describe("draw candidates", () => {
	it("lists each respondent once per semester", async () => {
		const { t, companyId, admin, createClosedCampaign, invite, loadCandidateUsernames } =
			await createDrawTester();
		const ada = await insertUser(t, "adalov@uio.no", { firstName: "Ada", lastName: "Lov" });
		const bo = await insertUser(t, "BoBerg@ifi.uio.no", { firstName: "Bo", lastName: "Berg" });
		const silent = await insertUser(t, "silent@uio.no");
		const late = await insertUser(t, "late@uio.no");
		const first = await createClosedCampaign("2026-07-31T22:00:00Z");
		const last = await createClosedCampaign("2026-12-31T22:59:00Z");
		const spring = await createClosedCampaign("2026-07-31T21:59:00Z");
		const next = await createClosedCampaign("2026-12-31T23:00:00Z");
		await createClosedCampaign("2026-10-01T16:00:00Z");
		await insertEvent(t, companyId, { eventStart: Date.parse("2026-10-02T16:00:00Z") });
		await invite(first.campaignId, ada._id);
		await invite(last.campaignId, ada._id);
		await invite(last.campaignId, bo._id);
		await invite(last.campaignId, silent._id, false);
		await invite(spring.campaignId, late._id);
		await invite(next.campaignId, late._id);

		expect(await asUser(t, admin).query(overview, autumn)).toEqual({
			answeredEvents: 2,
			winner: null,
			candidates: [
				{ userId: ada._id, name: "Ada Lov", username: "adalov" },
				{ userId: bo._id, name: "Bo Berg", username: "boberg" },
			],
		});
		expect(await loadCandidateUsernames({ semester: "vår", year: 2026 })).toEqual(["late"]);
		expect(await loadCandidateUsernames({ semester: "vår", year: 2025 })).toEqual([]);
	});

	it("keeps the full address outside UiO", async () => {
		const { t, createClosedCampaign, invite, loadCandidateUsernames } = await createDrawTester();
		const guest = await insertUser(t, "guest@example.test");
		const { campaignId } = await createClosedCampaign("2026-10-01T16:00:00Z");
		await invite(campaignId, guest._id);
		expect(await loadCandidateUsernames()).toEqual(["guest@example.test"]);
	});

	it("skips deleted users, anonymous invites and deleted events", async () => {
		const { t, createClosedCampaign, invite, loadCandidateUsernames } = await createDrawTester();
		const removed = await insertUser(t, "", { deleted: true });
		const student = await insertUser(t, "student@uio.no");
		const live = await createClosedCampaign("2026-10-01T16:00:00Z");
		const deleted = await createClosedCampaign("2026-10-02T16:00:00Z");
		await invite(live.campaignId, removed._id);
		await invite(live.campaignId, undefined);
		await invite(deleted.campaignId, student._id);
		await t.run((ctx) => ctx.db.patch(deleted.eventId, { deletedAt: 1 }));
		expect(await loadCandidateUsernames()).toEqual([]);
	});

	it.each<AccessRole>(["super-admin", "admin", "editor", "internal"])(
		"leaves out the %s role",
		async (role) => {
			const { t, createClosedCampaign, invite, loadCandidateUsernames } = await createDrawTester();
			const member = await insertUser(t, "member@uio.no");
			await grantRole(t, member._id, role);
			const { campaignId } = await createClosedCampaign("2026-10-01T16:00:00Z");
			await invite(campaignId, member._id);
			expect(await loadCandidateUsernames()).toEqual([]);
		},
	);

	it("leaves out internals but not former ones", async () => {
		const { t, createClosedCampaign, invite, loadCandidateUsernames } = await createDrawTester();
		const current = await insertUser(t, "current@uio.no");
		const former = await insertUser(t, "former@uio.no");
		await insertInternal(t, current._id, "Medlem");
		await insertInternal(t, former._id, "Tidligere", { deletedAt: 1 });
		const { campaignId } = await createClosedCampaign("2026-10-01T16:00:00Z");
		await invite(campaignId, current._id);
		await invite(campaignId, former._id);
		expect(await loadCandidateUsernames()).toEqual(["former"]);
	});

	it.each([
		["onboarding", []],
		["active", []],
		["offboarding", []],
		["offboarded", ["member"]],
		["cancelled", ["member"]],
	] as const)("matches the UiO address of an %s member", async (stage, expected) => {
		const { t, createClosedCampaign, invite, createMemberAccount, loadCandidateUsernames } =
			await createDrawTester();
		const member = await insertUser(t, "Member@uio.no");
		await createMemberAccount({ stage, uioEmail: "member@uio.no" });
		await createMemberAccount({ stage, workspaceEmail: "other@ifinavet.test" });
		const { campaignId } = await createClosedCampaign("2026-10-01T16:00:00Z");
		await invite(campaignId, member._id);
		expect(await loadCandidateUsernames()).toEqual(expected);
	});

	it.each<AccessRole | null>([null, "internal", "editor"])("refuses the %s role", async (role) => {
		const { t } = await createDrawTester();
		const user = await insertUser(t, "user@example.test");
		if (role) await grantRole(t, user._id, role);
		const client = asUser(t, user);
		expect(await getRefusalMessage(client.query(overview, autumn))).toContain("Unauthorized");
		expect(await getRefusalMessage(client.mutation(drawWinner, autumn))).toContain("Unauthorized");
	});

	it("refuses a signed-out caller", async () => {
		const { t } = await createDrawTester();
		await expect(t.query(overview, autumn)).rejects.toThrow();
		await expect(t.mutation(drawWinner, autumn)).rejects.toThrow();
	});
});

describe("winner draw", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	async function createDrawScenario() {
		const tester = await createDrawTester();
		const { t, admin, createClosedCampaign, invite } = tester;
		const students = [];
		const { campaignId } = await createClosedCampaign("2026-10-01T16:00:00Z");
		for (const name of ["ada", "bo", "cato"]) {
			const student = await insertUser(t, `${name}@uio.no`, { firstName: name });
			await invite(campaignId, student._id);
			students.push(student);
		}
		return { ...tester, students, client: asUser(t, admin) };
	}
	const stubRandom = (value: number) =>
		vi.spyOn(crypto, "getRandomValues").mockImplementation((values) => {
			(values as unknown as Uint32Array)[0] = value;
			return values;
		});

	it.each([
		[0, "ada"],
		[4, "bo"],
		[2, "cato"],
	])("saves the candidate at random value %i", async (value, username) => {
		const { client } = await createDrawScenario();
		const drawRequestedAt = Date.now();
		stubRandom(value);
		await client.mutation(drawWinner, autumn);
		const { winner } = await client.query(overview, autumn);
		expect(winner).toMatchObject({ username, drawnBy: "Test Testesen" });
		expect(winner?.drawnAt).toBeGreaterThanOrEqual(drawRequestedAt);
	});

	it("allows one draw per semester", async () => {
		const { t, client, students } = await createDrawScenario();
		await client.mutation(drawWinner, autumn);
		const { winner } = await client.query(overview, autumn);
		const secondAdmin = await insertUser(t, "other@example.test");
		await grantRole(t, secondAdmin._id, "super-admin");
		for (const caller of [client, asUser(t, secondAdmin)])
			expect(await getRefusalMessage(caller.mutation(drawWinner, autumn))).toContain(
				"allerede trukket",
			);
		expect((await client.query(overview, autumn)).winner).toEqual(winner);
		expect(students.map(({ _id }) => _id)).toContain(winner?.userId);
		expect(await t.run((ctx) => ctx.db.query("giftCardDraws").collect())).toHaveLength(1);
	});

	it("saves one winner when two draws race", async () => {
		const { t, client } = await createDrawScenario();
		const results = await Promise.allSettled([
			client.mutation(drawWinner, autumn),
			client.mutation(drawWinner, autumn),
		]);
		expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
		expect(await t.run((ctx) => ctx.db.query("giftCardDraws").collect())).toHaveLength(1);
	});

	it("keeps semesters apart", async () => {
		const { client, createClosedCampaign, invite, students } = await createDrawScenario();
		const { campaignId } = await createClosedCampaign("2026-03-01T16:00:00Z");
		await invite(campaignId, students[0]?._id);
		await client.mutation(drawWinner, autumn);
		const spring = { semester: "vår", year: 2026 } as const;
		expect((await client.query(overview, spring)).winner).toBeNull();
		await client.mutation(drawWinner, spring);
		expect((await client.query(overview, spring)).winner?.username).toBe("ada");
	});

	it("saves nothing without candidates", async () => {
		const { t, admin } = await createDrawTester();
		expect(await getRefusalMessage(asUser(t, admin).mutation(drawWinner, autumn))).toContain(
			"Ingen kan trekkes",
		);
		expect(await t.run((ctx) => ctx.db.query("giftCardDraws").collect())).toEqual([]);
	});

	it("outlives the accounts involved", async () => {
		const { t, client } = await createDrawScenario();
		await client.mutation(drawWinner, autumn);
		const { winner } = await client.query(overview, autumn);
		const former = await insertUser(t, "former@example.test");
		await t.run(async (ctx) => {
			const draw = await ctx.db.query("giftCardDraws").first();
			if (!winner || !draw) return;
			await ctx.db.patch(draw._id, { drawnBy: former._id });
			await ctx.db.delete(former._id);
			await ctx.db.patch(winner.userId, { email: "", firstName: "Slettet", deleted: true });
		});
		expect((await client.query(overview, autumn)).winner).toMatchObject({
			name: "Slettet Testesen",
			drawnBy: null,
		});
		expect(await getRefusalMessage(client.mutation(drawWinner, autumn))).toContain(
			"allerede trukket",
		);
	});
});
