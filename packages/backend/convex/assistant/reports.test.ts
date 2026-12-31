import { ASSISTANT_RETENTION_DAYS, MAX_ASSISTANT_REPORT_LENGTH } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertMember,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { AccessRole } from "../auth/accessRights";
import type { ActionCtx } from "../functions";
import { createAnswerTools } from "./chat";
import { TOOL_READERS } from "./reportAccess";
import { type AssistantAnswer, SourceList } from "./sources";

const { submit, withdraw, listByConversation, list, setHandled, countLookups } =
	api.assistant.reports;
const { save, eraseExpired } = internal.assistant.conversations;

const QUESTION = "Hva koster en bedpres?";
const SOURCE = { title: "Priser", url: "https://bifrost.example/priser", detail: "Bifrost" };
const TEXT = "Den koster 100 kroner [1].";

type ToolCalls = NonNullable<AssistantAnswer["toolCalls"]>;

const buildCalls = (...names: string[]): ToolCalls =>
	names.map((name, index) => ({ id: String(index + 1), name }));

async function createMember(t: TestBackend, role: AccessRole, name: string) {
	const user = await insertMember(t, role, `${name}@example.test`, { firstName: name });
	return { user, caller: asUser(t, user) };
}

async function setupMembers() {
	const { t } = await setup();
	const { user, caller: reporter } = await createMember(t, "internal", "Ada");
	const { caller: colleague } = await createMember(t, "internal", "Berit");
	const { caller: admin } = await createMember(t, "admin", "Cecilie");
	const saveTurn = (
		answer: Partial<AssistantAnswer> = {},
		conversationId?: Id<"assistantConversations">,
	) =>
		reporter.mutation(save, {
			conversationId,
			questionId: "q1",
			question: QUESTION,
			answer: { text: TEXT, sources: [SOURCE], toolCalls: buildCalls("get_products"), ...answer },
		});
	const countReports = async () =>
		(await t.run((ctx) => ctx.db.query("assistantReports").collect())).length;
	return { t, user, reporter, colleague, admin, saveTurn, countReports };
}

const listOpen = (admin: ReturnType<typeof asUser>) => admin.query(list, { isHandled: false });

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-30T10:00:00Z");
});
afterEach(() => {
	vi.useRealTimers();
});

describe("submit", () => {
	it("shows the admins the question and the answer, and nothing that identifies the reporter", async () => {
		const { user, reporter, admin, saveTurn } = await setupMembers();
		const { conversationId, turnId } = await saveTurn({
			toolCalls: [{ id: "1", name: "get_products", detail: "hemmelig søkeord", outcome: "empty" }],
		});
		await reporter.mutation(submit, { turnId, comment: "  Prisen er gammel.  " });

		const openReports = await listOpen(admin);
		expect(openReports).toEqual({
			hasMore: false,
			reports: [
				{
					reportId: expect.any(String),
					reportedAt: expect.closeTo(Date.now(), -1),
					comment: "Prisen er gammel.",
					question: QUESTION,
					text: TEXT,
					sources: [SOURCE],
				},
			],
		});
		const response = JSON.stringify(openReports);
		for (const secret of [user._id, "Ada", "ada@", conversationId, turnId, "hemmelig søkeord"])
			expect(response).not.toContain(secret);
	});

	it("refuses another person's turn, admins included, and a turn that is gone, with the same message", async () => {
		const { reporter, colleague, admin, saveTurn, countReports } = await setupMembers();
		const { conversationId, turnId } = await saveTurn();
		const messages = [
			await getRefusalMessage(colleague.mutation(submit, { turnId })),
			await getRefusalMessage(admin.mutation(submit, { turnId })),
		];
		await reporter.mutation(api.assistant.conversations.remove, { conversationId });
		messages.push(await getRefusalMessage(reporter.mutation(submit, { turnId })));
		expect(new Set(messages).size).toBe(1);
		expect(messages[0]).toContain("Samtalen er slettet");
		expect(await countReports()).toBe(0);
	});

	it("keeps one report with the last comment when it is sent twice", async () => {
		const { reporter, admin, saveTurn, countReports } = await setupMembers();
		const { turnId } = await saveTurn();
		await Promise.all([
			reporter.mutation(submit, { turnId, comment: "Først" }),
			reporter.mutation(submit, { turnId, comment: "Sist" }),
		]);
		expect(await countReports()).toBe(1);
		expect((await listOpen(admin)).reports.map(({ comment }) => comment)).toEqual(["Sist"]);
	});

	it.each([
		["blank", "   ", undefined],
		["longest", "a".repeat(MAX_ASSISTANT_REPORT_LENGTH), "a".repeat(MAX_ASSISTANT_REPORT_LENGTH)],
		["with a national identity number", "Gjelder 12345678901", "Gjelder [fjernet]"],
	])("saves a comment that is %s", async (_, comment, savedComment) => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId, comment });
		expect((await listOpen(admin)).reports[0]?.comment).toBe(savedComment);
	});

	it("refuses a comment that is too long", async () => {
		const { reporter, saveTurn, countReports } = await setupMembers();
		const { turnId } = await saveTurn();
		const comment = "a".repeat(MAX_ASSISTANT_REPORT_LENGTH + 1);
		expect(await getRefusalMessage(reporter.mutation(submit, { turnId, comment }))).toContain(
			String(MAX_ASSISTANT_REPORT_LENGTH),
		);
		expect(await countReports()).toBe(0);
	});
});

describe("access", () => {
	it.each(["editor", "internal", null] as const)("keeps %s away from the list", async (role) => {
		const { t, reporter, saveTurn } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId });
		const reportId = await t.run(async (ctx) => {
			const report = await ctx.db.query("assistantReports").first();
			if (!report) throw new Error("No report");
			return report._id;
		});
		const user = await insertUser(t, "outsider@example.test");
		if (role) await grantRole(t, user._id, role);
		const outsider = asUser(t, user);
		for (const refused of [
			outsider.query(list, { isHandled: false }),
			outsider.query(countLookups, {}),
			outsider.mutation(setHandled, { reportId, isHandled: true }),
		])
			expect(await getRefusalMessage(refused)).toContain("Unauthorized");
	});

	it("refuses people without a role to report, withdraw and look up", async () => {
		const { t, saveTurn } = await setupMembers();
		const { conversationId, turnId } = await saveTurn();
		const student = asUser(t, await insertUser(t, "student@example.test"));
		for (const refused of [
			student.mutation(submit, { turnId }),
			student.mutation(withdraw, { turnId }),
			student.query(listByConversation, { conversationId }),
		])
			expect(await getRefusalMessage(refused)).toContain("Unauthorized");
	});
});

describe("withdraw", () => {
	it("removes the report, and can be done twice", async () => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId });
		await reporter.mutation(withdraw, { turnId });
		await reporter.mutation(withdraw, { turnId });
		expect((await listOpen(admin)).reports).toEqual([]);
	});

	it("refuses everyone but the reporter", async () => {
		const { reporter, colleague, admin, saveTurn, countReports } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId });
		for (const caller of [colleague, admin])
			expect(await getRefusalMessage(caller.mutation(withdraw, { turnId }))).toContain(
				"Samtalen er slettet",
			);
		expect(await countReports()).toBe(1);
	});
});

describe("listByConversation", () => {
	it("tells the reporter which answers are reported", async () => {
		const { reporter, colleague, saveTurn } = await setupMembers();
		const { conversationId, turnId } = await saveTurn();
		const { turnId: secondTurnId } = await saveTurn({}, conversationId);
		await reporter.mutation(submit, { turnId, comment: "Feil pris" });
		expect(await reporter.query(listByConversation, { conversationId })).toEqual([
			{ turnId, isReportable: true, isReported: true },
			{ turnId: secondTurnId, isReportable: true, isReported: false },
		]);
		expect(await colleague.query(listByConversation, { conversationId })).toEqual([]);
		await reporter.mutation(api.assistant.conversations.remove, { conversationId });
		expect(await reporter.query(listByConversation, { conversationId })).toEqual([]);
	});
});

describe("setHandled", () => {
	it("moves a report between open and handled", async () => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId });
		const reportId = (await listOpen(admin)).reports[0]?.reportId as Id<"assistantReports">;
		await admin.mutation(setHandled, { reportId, isHandled: true });
		expect((await listOpen(admin)).reports).toEqual([]);
		expect((await admin.query(list, { isHandled: true })).reports).toHaveLength(1);
		await admin.mutation(setHandled, { reportId, isHandled: false });
		expect((await listOpen(admin)).reports).toHaveLength(1);
		expect((await admin.query(list, { isHandled: true })).reports).toEqual([]);
		await reporter.mutation(withdraw, { turnId });
		expect(
			await getRefusalMessage(admin.mutation(setHandled, { reportId, isHandled: true })),
		).toContain("trukket tilbake");
	});
});

describe("erasing", () => {
	it.each(["remove", "removeAll", "account"] as const)(
		"follows the conversation in %s",
		async (path) => {
			const { t, user, reporter, admin, saveTurn, countReports } = await setupMembers();
			const { conversationId, turnId } = await saveTurn();
			await reporter.mutation(submit, { turnId });
			if (path === "remove")
				await reporter.mutation(api.assistant.conversations.remove, { conversationId });
			if (path === "removeAll") await reporter.mutation(api.assistant.conversations.removeAll, {});
			if (path === "account")
				await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
					clerkUserId: user.externalId,
				});
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await countReports()).toBe(0);
			expect((await listOpen(admin)).reports).toEqual([]);
		},
	);

	it("follows the conversation when it expires", async () => {
		const { t, reporter, saveTurn, countReports } = await setupMembers();
		const { turnId } = await saveTurn();
		await reporter.mutation(submit, { turnId });
		vi.advanceTimersByTime(ASSISTANT_RETENTION_DAYS * DAY_MS - 1000);
		await t.mutation(eraseExpired, {});
		expect(await countReports()).toBe(1);
		vi.advanceTimersByTime(2000);
		await t.mutation(eraseExpired, {});
		expect(await countReports()).toBe(0);
	});

	it("skips a report without a turn", async () => {
		const { t, reporter, admin, saveTurn } = await setupMembers();
		const { conversationId, turnId } = await saveTurn();
		const { turnId: keptTurnId } = await saveTurn({ text: "Bli" }, conversationId);
		await reporter.mutation(submit, { turnId });
		await reporter.mutation(submit, { turnId: keptTurnId });
		await t.run((ctx) => ctx.db.delete(turnId));
		expect((await listOpen(admin)).reports.map(({ text }) => text)).toEqual(["Bli"]);
	});
});

describe("answers with content for the board", () => {
	it.each([
		["a board lookup", { toolCalls: buildCalls("get_products", "get_board_meetings") }],
		["a proposal", { toolCalls: buildCalls("propose_action") }],
		["an unknown tool", { toolCalls: buildCalls("get_secrets") }],
		["a tool named like an object property", { toolCalls: buildCalls("constructor") }],
		["sources without tool calls", { toolCalls: undefined }],
	])("refuses %s and every later answer, but not the earlier one", async (_, answer) => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const { conversationId, turnId } = await saveTurn();
		const { turnId: boardTurnId } = await saveTurn(answer, conversationId);
		const { turnId: laterTurnId } = await saveTurn({}, conversationId);
		for (const refusedTurnId of [boardTurnId, laterTurnId])
			expect(
				await getRefusalMessage(reporter.mutation(submit, { turnId: refusedTurnId })),
			).toContain(
				"samtalen har brukt noe ikke alle administratorer skal se, en vedlagt fil eller en Slack-tråd, eller laget et forslag til endring",
			);
		await reporter.mutation(submit, { turnId });
		expect((await listOpen(admin)).reports).toHaveLength(1);
		const states = await reporter.query(listByConversation, { conversationId });
		expect(states.map(({ isReportable }) => isReportable)).toEqual([true, false, false]);
	});

	it("shows the admins the charts of an answer", async () => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const charts = [
			{
				kind: "bar" as const,
				title: "Salg",
				series: ["Salg"],
				points: [
					{ label: "Vår", values: [2] },
					{ label: "Høst", values: [null] },
				],
			},
		];
		const { turnId } = await saveTurn({ charts, toolCalls: [{ id: "1", name: "show_chart" }] });
		await reporter.mutation(submit, { turnId });
		expect((await listOpen(admin)).reports[0]?.charts).toEqual(charts);
	});

	it("allows an answer without lookups", async () => {
		const { reporter, admin, saveTurn } = await setupMembers();
		const { turnId } = await saveTurn({ text: "Hei!", sources: [], toolCalls: undefined });
		await reporter.mutation(submit, { turnId });
		expect((await listOpen(admin)).reports).toHaveLength(1);
	});

	it("knows the readers of every tool", () => {
		const ctx = {} as ActionCtx;
		const names = Object.keys(createAnswerTools(ctx, new SourceList(), [], [], false));
		expect([...TOOL_READERS.keys()].sort()).toEqual(names.sort());
	});
});

describe("countLookups", () => {
	it("counts lookups by tool, without the text of any question", async () => {
		const { admin, saveTurn } = await setupMembers();
		await saveTurn({
			toolCalls: [
				{ id: "1", name: "search_documents", detail: "privat søk", outcome: "empty" },
				{ id: "2", name: "search_documents", outcome: "empty" },
				{ id: "3", name: "search_documents", outcome: "failed" },
				{ id: "4", name: "get_products" },
			],
		});
		await saveTurn({ toolCalls: [{ id: "1", name: "search_web", outcome: "failed" }] });
		await saveTurn({ toolCalls: undefined });
		expect(await admin.query(countLookups, {})).toEqual({
			answers: 3,
			lookups: [
				{ name: "search_documents", empty: 2, failed: 1 },
				{ name: "search_web", empty: 0, failed: 1 },
			],
		});
	});

	it("is empty without answers", async () => {
		const { admin } = await setupMembers();
		expect(await admin.query(countLookups, {})).toEqual({ answers: 0, lookups: [] });
	});
});
