import { MINUTE_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupIntern } from "../../test/assistant";
import { buildDelta, stubFakeModel, type Turn } from "../../test/fakeModel";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertEvent,
	insertUser,
	skipDelays,
	type TestBackend,
} from "../../test/fixtures";
import { captureEmails, listAll } from "../../test/mail";
import { setupPlan } from "../../test/semesterPlan";
import { api, internal } from "../_generated/api";
import type { MutationCtx } from "../functions";

const { ask } = api.assistant.chat;
const question = { question: "Hvem bestemmer?", questionId: "q1" };
const lookup = [{ name: "list_documents", args: {} }];
const proposal = [
	{
		name: "propose_action",
		args: {
			action: "events.setChecklistStep",
			input: { event: "Testarrangement", step: "food" },
		},
	},
];
const cutOff: Turn = [buildDelta({ content: "Styret bestemmer nesten" })];
const broken = vi.hoisted(() => ({
	failures: new Map<string, number>(),
	hold: Promise.resolve(),
	lookupDelayMs: 0,
}));

type Handler = { _handler: (ctx: MutationCtx, args: object) => Promise<unknown> };

function breakMutation(name: string, mutation: unknown) {
	const { _handler: handler } = mutation as Handler;
	Object.assign(mutation as Handler, {
		_handler: async (ctx: MutationCtx, args: object) => {
			const left = broken.failures.get(name) ?? 0;
			broken.failures.set(name, left - 1);
			if (left > 0) throw new Error("Write conflict for Hvem bestemmer?");
			return await handler(ctx, args);
		},
	});
}

vi.mock("./progress", async (importOriginal) => {
	const progress = await importOriginal<typeof import("./progress")>();
	breakMutation("report", progress.report);
	breakMutation("fail", progress.fail);
	return progress;
});
vi.mock("./actionTools", async (importOriginal) => {
	const actionTools = await importOriginal<typeof import("./actionTools")>();
	const createActionTools: typeof actionTools.createActionTools = (...options) => {
		const tools = actionTools.createActionTools(...options);
		const { execute } = tools.propose_action;
		Object.assign(tools.propose_action, {
			execute: async (...request: Parameters<typeof execute>) => {
				await broken.hold;
				return await execute(...request);
			},
		});
		return tools;
	};
	return { ...actionTools, createActionTools };
});
vi.mock("./lookups/semesterPlan", async (importOriginal) => {
	const { semesterPlan } = await importOriginal<typeof import("./lookups/semesterPlan")>();
	const find: typeof semesterPlan.find = async (...request) => {
		const isReleased = new Promise((resolve) => setTimeout(resolve, broken.lookupDelayMs));
		const found = await semesterPlan.find(...request);
		await isReleased;
		return found;
	};
	return { semesterPlan: { ...semesterPlan, find } };
});
vi.mock("./conversations", async (importOriginal) => {
	const conversations = await importOriginal<typeof import("./conversations")>();
	breakMutation("save", conversations.save);
	return conversations;
});

const listTurns = (t: TestBackend) => t.run((ctx) => ctx.db.query("assistantTurns").collect());
const listLogs = () => JSON.stringify(vi.mocked(console.error).mock.calls);

function holdModel() {
	const answer = fetch;
	let release: () => void = () => undefined;
	const isReleased = new Promise<void>((resolve) => {
		release = resolve;
	});
	vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
		await isReleased;
		return await answer(...request);
	});
	return release;
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
	broken.failures.clear();
	broken.hold = Promise.resolve();
	broken.lookupDelayMs = 0;
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("failed writes", () => {
	it("progress", async () => {
		const { intern } = await setupIntern();
		stubFakeModel(lookup, "Styret bestemmer.");
		broken.failures.set("report", 100);
		const { answer } = await intern.action(ask, question);
		expect(answer.text).toBe("Styret bestemmer.");
		expect(listLogs()).toContain("progress");
	});

	it("cleanup", async () => {
		const { intern } = await setupIntern();
		stubFakeModel(402);
		broken.failures.set("fail", 100);
		expect(await getRefusalMessage(intern.action(ask, question))).toContain("språkmodellen");
		expect(listLogs()).toContain("cleanup");
	});

	it("saving once", async () => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel("Styret bestemmer.");
		broken.failures.set("save", 1);
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.text).toBe("Styret bestemmer.");
		expect(sent).toHaveLength(1);
		expect(await listTurns(t)).toHaveLength(1);
	});

	it("saving every time", async () => {
		const { t, intern } = await setupIntern();
		stubFakeModel("Styret bestemmer.");
		broken.failures.set("save", 100);
		const refusal = await skipDelays(getRefusalMessage(intern.action(ask, question)));
		expect(refusal).toContain("Prøv igjen, og si fra til webansvarlig");
		expect(await listTurns(t)).toEqual([]);
		expect(listLogs()).toContain('{"step":"save","error":"Error"}');
		expect(listLogs()).not.toContain(question.question);
	});
});

describe("repeated question", () => {
	it("after the answer", async () => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel("Styret bestemmer.");
		const first = await intern.action(ask, question);
		expect(await intern.action(ask, question)).toEqual(first);
		expect(sent).toHaveLength(1);
		expect(await listTurns(t)).toHaveLength(1);
	});

	it("while the answer is made", async () => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel("Styret bestemmer.");
		const release = holdModel();
		const replies = Promise.all([intern.action(ask, question), intern.action(ask, question)]);
		await vi.advanceTimersByTimeAsync(3000);
		release();
		const [first, second] = await skipDelays(replies);
		expect(second).toEqual(first);
		expect(sent).toHaveLength(1);
		expect(await listTurns(t)).toHaveLength(1);
	});

	it("after a failure", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel(402);
		const refusal = await getRefusalMessage(intern.action(ask, question));
		expect(await getRefusalMessage(intern.action(ask, question))).toBe(refusal);
		expect(sent).toHaveLength(1);
	});

	it("after a stop, which cannot undo a finished answer", async () => {
		const { intern } = await setupIntern();
		stubFakeModel("Styret bestemmer.");
		const { stop } = api.assistant.progress;
		const first = await intern.action(ask, question);
		await intern.mutation(stop, { questionId: question.questionId });
		expect(await intern.action(ask, question)).toEqual(first);
		await intern.mutation(stop, { questionId: "q2" });
		const stopped = intern.action(ask, { ...question, questionId: "q2" });
		expect(await getRefusalMessage(stopped)).toContain("stoppet");
	});

	it("after the conversation is deleted", async () => {
		const { intern } = await setupIntern();
		stubFakeModel("Styret bestemmer.");
		const { conversationId } = await intern.action(ask, question);
		await intern.mutation(api.assistant.conversations.remove, { conversationId });
		expect(await getRefusalMessage(intern.action(ask, question))).toContain("avbrutt");
	});

	it("when the server died", async () => {
		const { t, user, intern } = await setupIntern();
		const { sent } = stubFakeModel("Styret bestemmer.");
		const { questionId } = question;
		await t.mutation(internal.assistant.progress.start, { userId: user._id, questionId });
		const askedAt = Date.now();
		const refusal = getRefusalMessage(intern.action(ask, question));
		expect(await skipDelays(refusal, 5000)).toContain("avbrutt");
		expect(Date.now() - askedAt).toBeLessThan(9 * MINUTE_MS);
		expect(sent).toEqual([]);
	});

	it("from someone else, or without a role", async () => {
		const { t, intern } = await setupIntern();
		const other = await insertUser(t, "other@ifinavet.no");
		const student = await insertUser(t, "student@uio.no");
		await grantRole(t, other._id, "internal");
		stubFakeModel("Mitt svar.", "Ditt svar.");
		const ownReply = await intern.action(ask, question);
		const { answer, conversationId } = await asUser(t, other).action(ask, question);
		expect(answer.text).toBe("Ditt svar.");
		expect(conversationId).not.toBe(ownReply.conversationId);
		expect(await getRefusalMessage(asUser(t, student).action(ask, question))).toContain(
			"Unauthorized",
		);
	});
});

describe("model that fails", () => {
	it.each<[string, Turn]>([
		["429", 429],
		["503", 503],
		["early stop", cutOff],
		["error in the stream", [{ error: { message: "overloaded" }, choices: [] }]],
		["empty answer", ""],
	])("%s", async (_name, failure) => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel(lookup, failure, "Styret bestemmer.");
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.text).toBe("Styret bestemmer.");
		expect(answer.toolCalls).toHaveLength(1);
		expect(sent).toHaveLength(3);
		expect(sent[2]?.messages.filter(({ role }) => role === "tool")).toHaveLength(1);
		expect(sent[2]?.tool_choice).toBe("auto");
		expect(await listTurns(t)).toHaveLength(1);
	});

	it("timeout", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel("Styret bestemmer.");
		const answer = fetch;
		const hang = () => new Response(new ReadableStream());
		vi.stubGlobal(
			"fetch",
			vi.fn(answer).mockImplementationOnce(async () => hang()),
		);
		const reply = await skipDelays(intern.action(ask, question), 1000);
		expect(reply.answer.text).toBe("Styret bestemmer.");
		expect(sent).toHaveLength(1);
	});

	it("answers from the lookups in the last try", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel(lookup, 503, cutOff, "Styret bestemmer. Datoen mangler.");
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.text).toBe("Styret bestemmer. Datoen mangler.");
		expect(sent.map(({ tool_choice }) => tool_choice)).toEqual(["auto", "auto", "auto", "none"]);
		expect(sent[3]?.messages.at(-1)?.content).toContain("Svar nå");
	});

	it("is not asked again when it refuses the key", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel(401, "Aldri brukt");
		await getRefusalMessage(intern.action(ask, question));
		expect(sent).toHaveLength(1);
	});

	it("never repeats a proposal", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		const { sent } = stubFakeModel(proposal, 503, "Jeg foreslår å krysse av for maten.");
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.proposals).toHaveLength(1);
		expect(sent.map(({ tool_choice }) => tool_choice)).toEqual(["auto", "auto", "none"]);
		expect(await t.run((ctx) => ctx.db.query("assistantProposals").collect())).toHaveLength(1);
	});

	it("waits for a proposal that outlives its round", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		broken.hold = new Promise((resolve) => setTimeout(resolve, 95_000));
		const { sent } = stubFakeModel(proposal, "Jeg foreslår å krysse av for maten.");
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.proposals).toHaveLength(1);
		expect(sent.map(({ tool_choice }) => tool_choice)).toEqual(["auto", "none"]);
		expect(sent[1]?.messages.at(-1)?.content).toContain("Svar nå");
	});

	it("stop while a proposal outlives its round", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		broken.hold = new Promise((resolve) => setTimeout(resolve, 10 * MINUTE_MS));
		const { sent } = stubFakeModel(proposal, "Aldri brukt");
		const askedAt = Date.now();
		const refusal = getRefusalMessage(intern.action(ask, question));
		setTimeout(
			() => intern.mutation(api.assistant.progress.stop, { questionId: question.questionId }),
			2 * MINUTE_MS,
		);
		expect(await skipDelays(refusal, 1000)).toContain("stoppet");
		expect(Date.now() - askedAt).toBeLessThan(3 * MINUTE_MS);
		expect(sent).toHaveLength(1);
	});

	it("keeps lookups from a round that ran out of time", async () => {
		const { intern } = await setupIntern();
		const calls = [
			{ name: "get_products", args: {} },
			{ name: "search_web", args: { query: "IT-markedet" } },
		];
		const { sent } = stubFakeModel(calls, "Styret bestemmer.");
		const answer = fetch;
		vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
			url.includes("/messages") ? new Promise(() => undefined) : answer(url, init),
		);
		const reply = await skipDelays(intern.action(ask, question), 1000);
		expect(reply.answer.text).toBe("Styret bestemmer.");
		expect(sent[1]?.messages.at(-2)).toMatchObject({
			role: "assistant",
			tool_calls: [{ function: { name: "get_products" } }],
		});
		expect(sent[1]?.messages.at(-1)).toMatchObject({
			role: "tool",
			content: expect.stringContaining("[1] Produkter og priser"),
		});
	});

	it("keeps a late answer about applications out of the reports", async () => {
		const { leader } = await setupPlan();
		broken.lookupDelayMs = 91_000;
		const { sent } = stubFakeModel(
			[{ name: "get_semester_plan", args: { semester: "vår", year: 2027 } }],
			"Fjordkode har søkt [1].",
		);
		const { conversationId, answer } = await skipDelays(leader.caller.action(ask, question));
		expect(sent[1]?.messages.at(-1)?.content).toContain("FJORDKODE AS");
		expect(answer.toolCalls).toMatchObject([{ name: "get_semester_plan", isRestricted: true }]);
		const [report] = await leader.caller.query(api.assistant.reports.listByConversation, {
			conversationId,
		});
		expect(report?.isReportable).toBe(false);
	});

	it("does not look up more when the time is up", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel(lookup, lookup, "Styret bestemmer.");
		const answer = fetch;
		vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
			vi.setSystemTime(Date.now() + 2.5 * MINUTE_MS);
			return await answer(...request);
		});
		const reply = await skipDelays(intern.action(ask, question));
		expect(reply.answer.text).toBe("Styret bestemmer.");
		expect(sent.map(({ tool_choice }) => tool_choice)).toEqual(["auto", "auto", "none"]);
	});

	it("stop between two tries", async () => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel(503, "Aldri brukt");
		const refusal = getRefusalMessage(intern.action(ask, question));
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		await intern.mutation(api.assistant.progress.stop, { questionId: question.questionId });
		expect(await skipDelays(refusal)).toContain("stoppet");
		expect(sent).toHaveLength(1);
		expect(await listTurns(t)).toEqual([]);
	});
});

describe("email", () => {
	const input = { to: "kontakt@testbedrift.invented", subject: "Velkommen", text: "Hei!" };
	const email = { name: "propose_action", args: { action: "emails.send", input } };

	async function setupEmail(...turns: Turn[]) {
		const sent = captureEmails();
		const world = await setupIntern();
		const model = stubFakeModel(...turns);
		const countCards = async () => [
			(await world.t.run((ctx) => ctx.db.query("assistantProposals").collect())).length,
			(await listAll(world.t, "emailDrafts")).length,
		];
		return { ...world, model, sent, countCards };
	}

	it("has one card when the question is repeated while the answer is made", async () => {
		const { intern, sent, countCards } = await setupEmail([email], "Se på kortet.");
		const release = holdModel();
		const replies = Promise.all([intern.action(ask, question), intern.action(ask, question)]);
		await vi.advanceTimersByTimeAsync(3000);
		release();
		const [first, second] = await skipDelays(replies);
		expect(second).toEqual(first);
		expect(first.answer.proposals).toHaveLength(1);
		expect(await countCards()).toEqual([1, 1]);
		expect(sent).toEqual([]);
	});

	it.each<[string, Turn]>([
		["503", 503],
		["early stop", cutOff],
		["second proposal", [email]],
	])("has one card after a %s", async (_name, failure) => {
		const { intern, sent, countCards } = await setupEmail([email], failure, "Se på kortet.");
		const { answer } = await skipDelays(intern.action(ask, question));
		expect(answer.proposals).toHaveLength(1);
		expect(await countCards()).toEqual([1, 1]);
		expect(sent).toEqual([]);
	});

	it("has one card when the model proposes it twice at once", async () => {
		const { intern, countCards } = await setupEmail([email, email], "Se på kortet.");
		const { answer } = await intern.action(ask, question);
		expect(answer.proposals).toHaveLength(1);
		expect(await countCards()).toEqual([1, 1]);
	});

	it("has one card when saving the answer fails", async () => {
		const { intern, sent, countCards } = await setupEmail([email], "Se på kortet.");
		broken.failures.set("save", 1);
		await skipDelays(intern.action(ask, question));
		expect(await countCards()).toEqual([1, 1]);
		expect(sent).toEqual([]);
	});

	it("is not sent again when the question is repeated after the approval", async () => {
		const { t, intern, sent, countCards } = await setupEmail([email], "Se på kortet.");
		const first = await intern.action(ask, question);
		const [proposalId = expect.fail()] = first.answer.proposals ?? [];
		const approval = { proposalId, cardVersion: 1 };
		await intern.mutation(api.assistant.proposals.confirm, approval);
		expect(await intern.action(ask, question)).toEqual(first);
		await intern.mutation(api.assistant.proposals.confirm, approval);
		expect(sent).toHaveLength(1);
		expect(await listAll(t, "emails")).toHaveLength(1);
		expect(await countCards()).toEqual([1, 1]);
	});
});
