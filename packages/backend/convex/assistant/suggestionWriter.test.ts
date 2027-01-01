import { ASSISTANT_RETENTION_DAYS } from "@workspace/shared/constants";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { convertOsloDateTime, DAY_MS, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertArticle, setupIntern } from "../../test/assistant";
import {
	asUser,
	insertEvent,
	insertInternal,
	insertMember,
	insertOrganizer,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { list, refresh } = api.assistant.suggestions;
const { conversations, suggestions } = internal.assistant;

const SECOND_MS = 1000;
const NOON = convertOsloDateTime("2026-10-14", "12:00");
const FIRST = [
	"Hvilke bedrifter bør jeg ringe først?",
	"Hvordan booker jeg rom til bedpres?",
	"Hvilken ukedag gir best oppmøte?",
];
const SECOND = [
	"Hvem kan hjelpe meg med stand?",
	"Hva koster en stillingsannonse?",
	"Når er neste genfors?",
];
const STANDARD = [
	"Hvordan kan vi få flere studenter på arrangementene?",
	"Hvordan holder jeg en bedpres?",
	"Hva koster en bedriftspresentasjon?",
];

type Reply = string[] | string | number | Error;
type Intern = Awaited<ReturnType<typeof setupIntern>>;

function fakeWriter(...replies: (Reply | Promise<Reply>)[]) {
	const sent: {
		model: string;
		provider: object;
		messages: { role: string; content: unknown }[];
	}[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			sent.push(JSON.parse(String(init.body)));
			const reply = (await replies[Math.min(sent.length, replies.length) - 1]) ?? [];
			if (reply instanceof Error) throw reply;
			if (typeof reply === "number") return Response.json({ error: {} }, { status: reply });
			const content = typeof reply === "string" ? reply : JSON.stringify({ questions: reply });
			return Response.json({
				id: "reply",
				model: "haiku",
				choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
				usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
			});
		}),
	);
	return sent;
}

const getPrompt = (sent: ReturnType<typeof fakeWriter>) => JSON.stringify(sent.at(-1)?.messages[1]);

const ask = (
	{ intern }: Pick<Intern, "intern">,
	question: string,
	conversationId?: Id<"assistantConversations">,
) =>
	intern.mutation(conversations.save, {
		conversationId,
		questionId: crypto.randomUUID(),
		question,
		answer: { text: "Svar.", sources: [] },
	});

async function open({ intern }: Pick<Intern, "intern">) {
	await intern.action(refresh, {});
	return await intern.query(list, { now: Date.now() });
}

const listRows = ({ t }: Pick<Intern, "t">) =>
	t.run((ctx) => ctx.db.query("assistantSuggestions").collect());

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: NOON });
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("refresh", () => {
	it("first opening", async () => {
		const sent = fakeWriter(FIRST);
		const context = await setupIntern();
		expect(await open(context)).toEqual(FIRST);
		expect(sent[0]).toMatchObject({
			model: "anthropic/claude-sonnet-5.6",
			provider: { only: ["anthropic"], data_collection: "deny" },
		});
	});

	it.each([
		["shortly after", HOUR_MS, FIRST],
		["just before the interval", 6 * HOUR_MS - SECOND_MS, FIRST],
		["after the interval", 6 * HOUR_MS + SECOND_MS, SECOND],
		["next day", DAY_MS, SECOND],
	])("%s", async (_name, delay, questions) => {
		const sent = fakeWriter(FIRST, SECOND);
		const context = await setupIntern();
		await open(context);
		await ask(context, "Hva er FIF?");
		vi.setSystemTime(NOON + delay);
		expect(await open(context)).toEqual(questions);
		expect(sent).toHaveLength(questions === FIRST ? 1 : 2);
	});

	it("new questions", async () => {
		const sent = fakeWriter(FIRST, SECOND);
		const context = await setupIntern();
		await open(context);
		const { conversationId } = await ask(context, "Hva er FIF?");
		await ask(context, "Hvem styrer det?", conversationId);
		vi.setSystemTime(NOON + DAY_MS);
		await open(context);
		for (const question of ["Hva er FIF?", "Hvem styrer det?", ...FIRST])
			expect(getPrompt(sent)).toContain(question);
	});

	it.each<[string, Reply, string[]]>([
		["slow answer", FIRST, FIRST],
		["no answer", new DOMException("The operation timed out", "TimeoutError"), STANDARD],
	])("two panels: %s", async (_name, reply, questions) => {
		let finishReply = (_reply: Reply) => {};
		const sent = fakeWriter(
			new Promise<Reply>((resolve) => {
				finishReply = resolve;
			}),
		);
		const context = await setupIntern();
		const writing = context.intern.action(refresh, {});
		await vi.waitFor(() => expect(sent).toHaveLength(1));
		expect(await context.intern.query(list, { now: Date.now() })).toEqual(STANDARD);
		expect(await open(context)).toEqual(STANDARD);
		finishReply(reply);
		await writing;
		expect(await open(context)).toEqual(questions);
		expect(sent).toHaveLength(1);
	});

	it("daily limit", async () => {
		const sent = fakeWriter(FIRST);
		const context = await setupIntern();
		for (let count = 0; count < 15; count++) {
			await context.intern.action(refresh, {});
			await context.intern.mutation(api.assistant.conversations.removeAll, {});
		}
		expect(sent).toHaveLength(5);
		vi.setSystemTime(NOON + DAY_MS);
		await context.intern.action(refresh, {});
		expect(sent).toHaveLength(6);
	});

	it("unauthorized callers", async () => {
		const sent = fakeWriter(FIRST);
		const { t } = await setup();
		const student = await insertUser(t, "student@student.no");
		await expect(asUser(t, student).action(refresh, {})).rejects.toThrow("Unauthorized");
		await expect(t.action(refresh, {})).rejects.toThrow();
		expect(sent).toEqual([]);
	});

	it("two members", async () => {
		const sent = fakeWriter(FIRST, SECOND);
		const context = await setupIntern();
		await ask(context, "Hva er kaffebudsjettet?");
		await open(context);
		const colleague = asUser(
			context.t,
			await insertMember(context.t, "internal", "kollega@ifinavet.no"),
		);
		expect(await open({ intern: colleague })).toEqual(SECOND);
		expect(getPrompt(sent)).not.toContain("kaffebudsjettet");
		expect(await context.intern.query(list, { now: Date.now() })).toEqual(FIRST);
	});
});

describe("failures", () => {
	it.each<[string, Reply]>([
		["refused call", 400],
		["broken connection", new TypeError("fetch failed")],
		["wrong shape", '{"questions":"Hva?"}'],
		["cut reply", '{"questions":["Hva'],
		["no questions", []],
	])("%s", async (_name, reply) => {
		const context = await setupIntern();
		fakeWriter(reply);
		expect(await open(context)).toEqual(STANDARD);
		const sent = fakeWriter(FIRST);
		vi.setSystemTime(NOON + 9 * MINUTE_MS);
		expect(await open(context)).toEqual(STANDARD);
		expect(sent).toEqual([]);
		vi.setSystemTime(NOON + 10 * MINUTE_MS + SECOND_MS);
		expect(await open(context)).toEqual(FIRST);
	});

	it("missing key", async () => {
		vi.stubEnv("OPENROUTER_API_KEY", "");
		const sent = fakeWriter(FIRST);
		const context = await setupIntern();
		expect(await open(context)).toEqual(STANDARD);
		expect(sent).toEqual([]);
		expect(await listRows(context)).toEqual([]);
	});

	it("suggestion age", async () => {
		fakeWriter(FIRST, 400);
		const context = await setupIntern();
		await open(context);
		vi.setSystemTime(NOON + 7 * HOUR_MS);
		expect(await open(context)).toEqual(FIRST);
		vi.setSystemTime(NOON + DAY_MS + SECOND_MS);
		expect(await open(context)).toEqual(STANDARD);
	});

	it.each([
		["no set", undefined, STANDARD],
		["fresh set", 0, FIRST],
		["almost a day old", DAY_MS - SECOND_MS, FIRST],
		["a day old", DAY_MS + SECOND_MS, STANDARD],
	])("questions before the model answers: %s", async (_name, age, questions) => {
		fakeWriter(FIRST);
		const context = await setupIntern();
		if (age !== undefined) await open(context);
		vi.setSystemTime(NOON + (age ?? 0));
		expect(await context.intern.query(list, { now: Date.now() })).toEqual(questions);
	});

	it("log content", async () => {
		fakeWriter(400);
		const context = await setupIntern();
		await ask(context, "Hva er kaffebudsjettet?");
		await open(context);
		const logged = [vi.mocked(console.error).mock.calls, vi.mocked(console.info).mock.calls];
		expect(console.error).toHaveBeenCalled();
		expect(JSON.stringify(logged)).not.toContain("kaffe");
	});
});

describe("written questions", () => {
	it("question filter", async () => {
		const context = await setupIntern();
		await ask(context, "Hva er FIF egentlig?");
		fakeWriter(FIRST, [
			"hva er fif, egentlig",
			"HVILKEN ukedag gir best oppmøte",
			"Hva?",
			`Hva ${"a".repeat(120)}?`,
			"  Hvem kan\nhjelpe meg \u2014 med stand?",
			"Hvem kan hjelpe meg med stand",
		]);
		await open(context);
		vi.setSystemTime(NOON + DAY_MS);
		expect(await open(context)).toEqual([
			"Hvem kan hjelpe meg, med stand?",
			...STANDARD.slice(0, 2),
		]);
	});

	it("question count", async () => {
		fakeWriter([...FIRST, ...SECOND]);
		expect(await open(await setupIntern())).toEqual(FIRST);
	});

	it("asked questions", async () => {
		fakeWriter([...FIRST, ...SECOND, "Hva er det syvende spørsmålet?"]);
		const context = await setupIntern();
		await open(context);
		for (const question of FIRST.slice(0, 2)) await ask(context, question);
		expect(await open(context)).toEqual([FIRST[2], ...SECOND.slice(0, 2)]);
		for (const question of [...FIRST.slice(2), ...SECOND]) await ask(context, question);
		expect(await open(context)).toEqual(STANDARD);
	});

	it("standard questions", async () => {
		fakeWriter(FIRST);
		const context = await setupIntern();
		await open(context);
		await ask(context, FIRST[0] ?? "");
		expect(await context.intern.query(list, { now: Date.now() })).toEqual([
			...FIRST.slice(1),
			STANDARD[0],
		]);
	});

	it("earlier questions", async () => {
		const context = await setupIntern();
		const days = Array.from({ length: 10 }, (_, day) =>
			["a", "b", "c"].map((letter) => `Hva skjer på dag ${day}${letter}?`),
		);
		const sent = fakeWriter(...days);
		for (const day of days.keys()) {
			vi.setSystemTime(NOON + day * DAY_MS);
			expect(await open(context)).toEqual(days[day]);
		}
		expect(getPrompt(sent)).toContain("dag 1a?");
		const [row] = await listRows(context);
		expect(row?.earlierQuestions).toHaveLength(24);
	});
});

describe("facts", () => {
	it("prompt content", async () => {
		const sent = fakeWriter(FIRST);
		const context = await setupIntern();
		const { t, user, companyId, intern } = context;
		await insertInternal(t, user._id, "Økonomiansvarlig");
		await insertArticle(t, { title: "Slik fører du regnskap" });
		await insertArticle(t, { title: "Hemmelig utkast", published: false });
		const eventId = await insertEvent(t, companyId, {
			title: "Bedpres med Eksempel AS",
			eventStart: NOON + 5 * DAY_MS,
		});
		await insertOrganizer(t, eventId, user._id);
		await intern.action(refresh, {});
		const prompt = getPrompt(sent);
		for (const fact of ["Økonomiansvarlig", "Slik fører du regnskap", "Eksempel AS", "2026-10-19"])
			expect(prompt).toContain(fact);
		expect(prompt).not.toContain("Hemmelig utkast");
		expect(prompt).not.toContain("intern@ifinavet.no");
	});

	it.each([
		["board", "Økonomiansvarlig", {}, true],
		["planner", NO_POSITION, { semesterPlanAccess: true }, false],
		["intern", NO_POSITION, {}, false],
	])("lookups: %s", async (_name, position, access, hasMeetings) => {
		const sent = fakeWriter(FIRST);
		const { t, user, intern } = await setupIntern();
		await insertInternal(t, user._id, position, access);
		await intern.action(refresh, {});
		expect(getPrompt(sent).includes("Hent styremøtene i Bifrost")).toBe(hasMeetings);
		for (const lookup of ["Hent semesterplanen", "Søk i dokumentene", "Hent besøkstall"])
			expect(getPrompt(sent)).toContain(lookup);
	});
});

describe("erasure", () => {
	it("deleted conversation", async () => {
		fakeWriter(FIRST);
		const context = await setupIntern();
		const { conversationId } = await ask(context, "Hva er FIF?");
		await open(context);
		await context.intern.mutation(api.assistant.conversations.remove, { conversationId });
		expect(await listRows(context)).toEqual([]);
	});

	it("deleted history", async () => {
		fakeWriter(FIRST);
		const context = await setupIntern();
		await open(context);
		const colleague = await insertMember(context.t, "internal", "kollega@ifinavet.no");
		await open({ intern: asUser(context.t, colleague) });
		await context.intern.mutation(api.assistant.conversations.removeAll, {});
		expect((await listRows(context)).map(({ userId }) => userId)).toEqual([colleague._id]);
	});

	it("retention period", async () => {
		fakeWriter(FIRST);
		const context = await setupIntern();
		await open(context);
		vi.setSystemTime(NOON + 29 * DAY_MS);
		await open(context);
		vi.setSystemTime(NOON + ASSISTANT_RETENTION_DAYS * DAY_MS - SECOND_MS);
		await context.t.mutation(conversations.eraseExpired, {});
		expect(await listRows(context)).toHaveLength(1);
		vi.setSystemTime(NOON + ASSISTANT_RETENTION_DAYS * DAY_MS + SECOND_MS);
		await context.t.mutation(conversations.eraseExpired, {});
		expect(await listRows(context)).toEqual([]);
	});

	it("deletion during write", async () => {
		const context = await setupIntern();
		const claimedAt = await context.intern.mutation(suggestions.claim, {});
		if (claimedAt === null) throw new Error("Expected a claim");
		await context.intern.mutation(api.assistant.conversations.removeAll, {});
		await context.intern.mutation(suggestions.save, { claimedAt, questions: FIRST });
		expect(await listRows(context)).toEqual([]);
	});
});
