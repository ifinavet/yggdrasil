import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertUser,
	setup,
	skipDelays,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { list, turns, remove, removeAll } = api.assistant.conversations;
const { save, history, eraseExpired } = internal.assistant.conversations;
const answer = { text: "Et fond.", sources: [] };
const answered = { questionId: "q1", answer };

async function setupIntern(t: TestBackend, email: string) {
	const user = await insertUser(t, email);
	await grantRole(t, user._id, "internal");
	return { userId: user._id, intern: asUser(t, user) };
}

async function setupTwo() {
	const { t } = await setup();
	const [{ userId, intern }, { intern: other }] = [
		await setupIntern(t, "intern@ifinavet.no"),
		await setupIntern(t, "other@ifinavet.no"),
	];
	return { t, userId, intern, other };
}

const listStored = (t: TestBackend) =>
	t.run(async (ctx) => ({
		conversations: await ctx.db.query("assistantConversations").collect(),
		turns: await ctx.db.query("assistantTurns").collect(),
	}));

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

describe("saved conversations", () => {
	it("lists the last used first, with the first question as title", async () => {
		const { intern } = await setupTwo();
		const { conversationId: first, turnId } = await intern.mutation(save, {
			question: `Hva\ner ${"a".repeat(100)}`,
			...answered,
		});
		vi.advanceTimersByTime(1000);
		const { conversationId: second } = await intern.mutation(save, {
			question: "Hva er FIF?",
			...answered,
		});
		vi.advanceTimersByTime(1000);
		const { turnId: nextTurnId } = await intern.mutation(save, {
			conversationId: first,
			question: "Og nå?",
			...answered,
		});
		const listed = await intern.query(list, {});
		expect(listed.map(({ _id }) => _id)).toEqual([first, second]);
		expect(listed[0]?.title).toMatch(/^Hva er a+$/);
		expect(listed[0]?.title).toHaveLength(80);
		expect(await intern.query(turns, { conversationId: first })).toEqual([
			{ turnId, question: expect.stringContaining("Hva\ner"), answer },
			{ turnId: nextTurnId, question: "Og nå?", answer },
		]);
	});

	it("keeps everyone else out, also other internals and admins", async () => {
		const { t, intern, other } = await setupTwo();
		const admin = await insertUser(t, "admin@ifinavet.no");
		await grantRole(t, admin._id, "super-admin");
		const { conversationId } = await intern.mutation(save, { question: "Hei", ...answered });
		for (const caller of [other, asUser(t, admin)]) {
			expect(await caller.query(list, {})).toEqual([]);
			for (const refused of [
				caller.query(turns, { conversationId }),
				caller.query(history, { conversationId }),
				caller.mutation(remove, { conversationId }),
				caller.mutation(save, { conversationId, question: "Innbrudd", ...answered }),
			])
				expect(await getRefusalMessage(refused)).toContain("Samtalen er slettet");
			await caller.mutation(removeAll, {});
		}
		expect((await listStored(t)).turns.map(({ question }) => question)).toEqual(["Hei"]);
	});

	it("refuses people without a role", async () => {
		const { t, intern } = await setupTwo();
		const { conversationId } = await intern.mutation(save, { question: "Hei", ...answered });
		const student = asUser(t, await insertUser(t, "student@uio.no"));
		for (const refused of [
			student.query(list, {}),
			student.query(turns, { conversationId }),
			student.mutation(remove, { conversationId }),
			student.mutation(removeAll, {}),
			student.mutation(save, { question: "Hei", ...answered }),
		])
			expect(await getRefusalMessage(refused)).toContain("Unauthorized");
	});

	it("deletes one conversation for good, and does not bring it back", async () => {
		const { t, intern } = await setupTwo();
		const { conversationId } = await intern.mutation(save, { question: "Bort", ...answered });
		const { conversationId: keptConversationId } = await intern.mutation(save, {
			question: "Bli",
			...answered,
		});
		await intern.mutation(remove, { conversationId });
		const late = intern.mutation(save, { conversationId, question: "For sent", ...answered });
		expect(await getRefusalMessage(late)).toContain("Samtalen er slettet");
		const { conversations, turns: rows } = await listStored(t);
		expect(conversations.map(({ _id }) => _id)).toEqual([keptConversationId]);
		expect(rows.map(({ question }) => question)).toEqual(["Bli"]);
	});

	it("deletes all of them, but nobody else's", async () => {
		const { t, intern, other } = await setupTwo();
		for (let count = 0; count < 12; count++)
			await intern.mutation(save, { question: "Hei", ...answered });
		const { conversationId: otherConversationId } = await other.mutation(save, {
			question: "Min",
			...answered,
		});
		await intern.mutation(removeAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const { conversations, turns: rows } = await listStored(t);
		expect(conversations.map(({ _id }) => _id)).toEqual([otherConversationId]);
		expect(rows).toHaveLength(1);
	});

	it("deletes all of them, also one that is answered while it deletes", async () => {
		const { t, intern } = await setupTwo();
		const ids: Id<"assistantConversations">[] = [];
		for (let count = 0; count < 7; count++)
			ids.push((await intern.mutation(save, { question: "Hei", ...answered })).conversationId);
		vi.advanceTimersByTime(1000);
		await intern.mutation(removeAll, {});
		const left = (await listStored(t)).conversations.at(-1)?._id;
		vi.setSystemTime(Date.now() + 1000);
		await intern.mutation(save, { conversationId: left, question: "Mer", ...answered });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(left).toBe(ids.at(-1));
		expect(await listStored(t)).toEqual({ conversations: [], turns: [] });
	});

	it("erases conversations that have not been used for the retention period", async () => {
		const { t, userId, intern } = await setupTwo();
		const ids: Id<"assistantConversations">[] = [];
		for (let count = 0; count < 7; count++)
			ids.push((await intern.mutation(save, { question: "Gammel", ...answered })).conversationId);
		const [used] = ids as [Id<"assistantConversations">];
		await t.mutation(internal.assistant.progress.start, {
			userId,
			questionId: "stopped",
		});
		const listProgress = () => t.run((ctx) => ctx.db.query("assistantProgress").collect());
		vi.advanceTimersByTime(ASSISTANT_RETENTION_DAYS * DAY_MS - 1000);
		await intern.mutation(save, { conversationId: used, question: "Ny", ...answered });
		await t.mutation(eraseExpired, {});
		expect((await listStored(t)).conversations).toHaveLength(7);
		expect(await listProgress()).toEqual([]);
		vi.advanceTimersByTime(2000);
		await t.mutation(eraseExpired, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const { conversations, turns: rows } = await listStored(t);
		expect(conversations.map(({ _id }) => _id)).toEqual([used]);
		expect(rows.map(({ question }) => question)).toEqual(["Gammel", "Ny"]);
	});

	it("stops a conversation that has become too long", async () => {
		const { intern } = await setupTwo();
		const { conversationId } = await intern.mutation(save, { question: "1", ...answered });
		for (let count = 1; count < 50; count++)
			await intern.mutation(save, { conversationId, question: "Mer", ...answered });
		expect(await getRefusalMessage(intern.query(history, { conversationId }))).toContain(
			"for lang",
		);
		expect(await intern.query(turns, { conversationId })).toHaveLength(50);
	});
});

describe("asking", () => {
	it("saves the answer without national identity and account numbers, and nothing when it fails", async () => {
		const { t, intern } = await setupTwo();
		vi.stubEnv("OPENROUTER_API_KEY", "key");
		const bodies: string[] = [];
		const reply = { choices: [{ index: 0, delta: { content: "Ok." }, finish_reason: "stop" }] };
		vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
			bodies.push(String(init.body));
			return bodies.length > 1
				? Response.json({ error: {} }, { status: 503 })
				: new Response(`data: ${JSON.stringify(reply)}\n\ndata: [DONE]\n\n`);
		});
		const question = "Hva gjør jeg med 12345678901 og 1234 56 78903 når passordet er borte?";
		const clean = "Hva gjør jeg med [fjernet] og [fjernet] når passordet er borte?";
		const { conversationId, turnId } = await intern.action(api.assistant.chat.ask, {
			question,
			questionId: "1",
		});
		expect(bodies[0]).toContain(clean);
		const saved = [{ turnId, question: clean, answer: { text: "Ok.", sources: [] } }];
		expect(await intern.query(turns, { conversationId })).toEqual(saved);
		const failure = intern.action(api.assistant.chat.ask, {
			conversationId,
			question: "Mer?",
			questionId: "2",
		});
		await skipDelays(getRefusalMessage(failure));
		expect((await listStored(t)).turns).toHaveLength(1);
	});
});
