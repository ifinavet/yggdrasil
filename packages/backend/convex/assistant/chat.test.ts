import { REPOSITORY_URL } from "@workspace/shared/constants";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { MINUTE_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCodeArchive, insertDocument, setupIntern } from "../../test/assistant";
import { buildDelta, stubFakeModel } from "../../test/fakeModel";
import {
	asUser,
	getProductId,
	getRefusalMessage,
	insertApplication,
	insertEvent,
	insertInternal,
	insertMember,
	insertPosition,
	insertSemester,
	insertUser,
	setup,
	skipDelays,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { refreshEventStats } from "../engagement/stats";
import type { ActionCtx } from "../functions";
import { LOOKUPS } from "./lookups";
import { prepareDraft } from "./sources";
import { searchWeb } from "./web";

const { ask } = api.assistant.chat;
const questionId = "q1";
const buildQuestion = (text: string) => ({ question: text, questionId: crypto.randomUUID() });

const parseRows = (result = ""): Record<string, unknown>[] =>
	result
		.split("\n")
		.slice(1)
		.map((row) => JSON.parse(row));

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("asking", () => {
	it("searches, reads and answers with numbered sources", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "10.11", "Styret drøftet straffepils.");
		await insertDocument(t, "24.11", "Straffepils ble vedtatt enstemmig.");
		const { sent, getToolResults } = stubFakeModel(
			[{ name: "search_documents", args: { queries: ["straffepils", "vedtatt enstemmig"] } }],
			[{ name: "read_document", args: { number: 1 } }],
			"Straffepils ble drøftet [2]. Det ble vedtatt etterpå [2, 1]. Tull [9].",
		);
		const { answer } = await intern.action(ask, buildQuestion("Er straffepils vedtatt?"));
		expect(sent[0]?.provider).toEqual({ only: ["anthropic"], data_collection: "deny" });
		expect(answer.text).toBe("Straffepils ble drøftet [1]. Det ble vedtatt etterpå [1][2]. Tull.");
		expect(answer.sources.map(({ title }) => title)).toEqual(["10.11", "24.11"]);
		expect(answer.sources[1]?.url).toBe("https://docs.google.com/document/d/24.11/edit");
		expect(getToolResults()[1]).toContain("[1] 24.11");
		expect(JSON.stringify(sent[0]?.messages[0])).toContain("29. desember 2026");
		const reply = sent[2]?.messages.find(({ reasoning_details }) => reasoning_details);
		expect(reply?.reasoning_details).toEqual([
			{ type: "reasoning.text", index: 0, text: "Først søker jeg.", signature: "s" },
		]);
	});

	it("caches the rules and the lookups between rounds", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "guide", "Bestill mat til bedpres.");
		const { sent } = stubFakeModel(
			[{ name: "search_documents", args: { queries: ["bedpres"] } }],
			[{ name: "read_document", args: { number: 1 } }],
			"Bestill mat [1].",
		);
		await intern.action(ask, buildQuestion("Hva gjør jeg før en bedpres?"));
		expect(sent).toHaveLength(3);
		for (const [index, { messages, tools, cache_control }] of sent.entries()) {
			const previous = sent[index - 1] ?? { messages: [], tools };
			expect(cache_control).toEqual({ type: "ephemeral" });
			expect(messages[0]?.content).toMatchObject([
				{ cache_control: { type: "ephemeral", ttl: "1h" } },
			]);
			expect(messages.slice(0, previous.messages.length)).toEqual(previous.messages);
			expect(tools).toEqual(previous.tools);
		}
	});

	describe("token log", () => {
		const usage = {
			prompt_tokens: 100,
			completion_tokens: 10,
			total_tokens: 110,
			prompt_tokens_details: { cached_tokens: 70, cache_write_tokens: 20 },
		};
		const totals = {
			inputTokens: 200,
			cacheReadTokens: 140,
			cacheWriteTokens: 40,
			outputTokens: 20,
		};
		const model = "anthropic/claude-sonnet-5.6";
		const buildLookup = (cost?: number, upstreamCost?: number) => [
			buildDelta({
				tool_calls: [
					{
						index: 0,
						id: "call",
						type: "function",
						function: { name: "list_documents", arguments: "{}" },
					},
				],
			}),
			{
				...buildDelta({}, "tool_calls"),
				model,
				usage: { ...usage, cost, cost_details: { upstream_inference_cost: upstreamCost } },
			},
		];

		it.each([
			{ name: "sums the cost of all rounds", cost: 0.25, costUsd: 0.5 },
			{ name: "leaves out a cost that is not reported", cost: undefined, costUsd: undefined },
			{ name: "counts the price of an own provider key", cost: 0, upstream: 0.5, costUsd: 0.75 },
			{ name: "counts a price reported twice once", cost: 0.25, upstream: 0.25, costUsd: 0.5 },
		])("$name, without the question or the answer", async ({ cost, upstream, costUsd }) => {
			const { intern } = await setupIntern();
			const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
			stubFakeModel(buildLookup(cost, upstream), [
				buildDelta({ content: "Styret." }),
				{ ...buildDelta({}, "stop"), model, usage: { ...usage, cost: 0.25 } },
			]);
			await intern.action(ask, buildQuestion("Hvem bestemmer?"));
			expect(info.mock.calls).toEqual([
				["Tokens for an answer", { models: [model], calls: 2, ...totals, costUsd }],
			]);
		});

		it("counts the finished rounds of an answer that fails", async () => {
			const { intern } = await setupIntern();
			const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
			stubFakeModel(buildLookup(0.25), 500);
			await expect(
				skipDelays(intern.action(ask, buildQuestion("Hvem bestemmer?"))),
			).rejects.toThrow();
			expect(info.mock.calls).toEqual([
				["Tokens for an answer", expect.objectContaining({ calls: 1, costUsd: 0.25 })],
			]);
		});
	});

	it("opens the documents that a document links to", async () => {
		const { t, intern } = await setupIntern();
		const mail = "https://docs.google.com/document/u/2/d/mail-mal_1/edit#heading=h.1";
		await insertDocument(t, "guide", `Send første mail (${mail}).`);
		await insertDocument(t, "mail-mal_1", "Hei! Vi gleder oss til bedpres.");
		const { getToolResults } = stubFakeModel(
			[
				{ name: "read_document", args: { link: mail } },
				{ name: "read_document", args: { link: "https://drive.google.com/open?id=mail-mal_1" } },
				{ name: "read_document", args: { link: "https://docs.google.com/document/d/other/edit" } },
				{ name: "read_document", args: { link: "https://example.com" } },
			],
			"Send mailen [1].",
		);
		const { answer } = await intern.action(ask, buildQuestion("Hva skriver jeg til bedriften?"));
		expect(getToolResults()[0]).toContain("Vi gleder oss til bedpres");
		expect(getToolResults()[1]).toBe(getToolResults()[0]);
		expect(getToolResults().slice(2).join()).not.toMatch(/gleder|Send første/);
		expect(answer.sources.map(({ title }) => title)).toEqual(["mail-mal_1"]);
	});

	it("only links to addresses from the documents", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "guide", "Book stand: https://nettskjema.no/a/63288?side[1]=a#/page/1");
		stubFakeModel(
			[{ name: "search_documents", args: { queries: ["stand"] } }],
			"[Book stand](https://nettskjema.no/a/63288?side[1]=a#/page/1) [1] eller [ring](https://example.com/x).\n\n [1]: #",
		);
		const { answer } = await intern.action(ask, buildQuestion("Hvordan booker jeg stand?"));
		expect(answer.text).toBe(
			"[Book stand](https://nettskjema.no/a/63288?side[1]=a#/page/1) [1] eller ring.",
		);
	});

	it("links to files in Drive without choosing a Google account for the reader", async () => {
		const { t, intern } = await setupIntern();
		const plan = "https://docs.google.com/spreadsheets/u/2/d/plan/edit?gid=7&usp=sharing#gid=7";
		await insertDocument(t, "guide", `Se ${plan}`, {
			url: "https://docs.google.com/document/d/guide/edit?usp=drivesdk&ouid=118",
		});
		const clean = "https://docs.google.com/spreadsheets/d/plan/edit?gid=7#gid=7";
		const { getToolResults } = stubFakeModel(
			[{ name: "search_documents", args: { queries: ["se"] } }],
			`Se [planen](${clean}) [1].`,
		);
		const {
			answer: { text, sources },
		} = await intern.action(ask, buildQuestion("Hvor er planen?"));
		expect(getToolResults()[0]).toContain(`Se ${clean}`);
		expect(text).toBe(`Se [planen](${clean}) [1].`);
		expect(sources[0]?.url).toBe("https://docs.google.com/document/d/guide/edit");
	});

	it("sends the last five saved turns without their old numbers", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "priser", "En bedpres koster 30 000 kr.");
		const { sent } = stubFakeModel(
			[{ name: "search_documents", args: { queries: ["bedpres"] } }],
			"30 000 kr [1].",
		);
		const { conversationId } = await intern.action(ask, buildQuestion("Hva koster en bedpres?"));
		const getSentContents = () =>
			sent
				.at(-1)
				?.messages.filter(({ role }) => role !== "system")
				.map(({ content }) => content);
		await intern.action(ask, { ...buildQuestion("Hva med [30, 40]?"), conversationId });
		expect(getSentContents()).toEqual([
			"Hva koster en bedpres?",
			"30 000 kr.",
			"Hva med [30, 40]?",
		]);
		for (const text of ["3", "4", "5", "6", "7"])
			await intern.action(ask, { ...buildQuestion(text), conversationId });
		expect(getSentContents()).toHaveLength(11);
		expect(getSentContents()?.[0]).toBe("Hva med [30, 40]?");
	});

	it("answers with what it has found when the lookups are used up", async () => {
		const { intern } = await setupIntern();
		const lookup = [{ name: "list_documents", args: {} }];
		const { sent } = stubFakeModel(...Array(7).fill(lookup), "Satsene står i standardvilkårene.");
		const { answer } = await intern.action(ask, buildQuestion("Hva koster det å avlyse?"));
		expect(answer.text).toBe("Satsene står i standardvilkårene.");
		expect(sent[7]?.messages.at(-1)?.content).toContain("Svar nå");
	});

	it("stops using tools after seven rounds", async () => {
		const { intern } = await setupIntern();
		const { sent } = stubFakeModel(...Array(7).fill([{ name: "list_documents", args: {} }]), "");
		const refusal = getRefusalMessage(intern.action(ask, buildQuestion("Hei")));
		expect(await skipDelays(refusal)).toContain("klarte ikke å lage et svar");
		expect(sent.map(({ tool_choice }) => tool_choice)).toEqual([
			...Array(7).fill("auto"),
			...Array(3).fill("none"),
		]);
	});

	it("survives unknown tools and broken arguments", async () => {
		const { intern } = await setupIntern();
		const { getToolResults } = stubFakeModel(
			[
				{ name: "delete_everything", args: {} },
				{ name: "toString", args: {} },
				{ name: "read_document", args: { number: "x" } },
				{ name: "read_document", args: { number: 7 } },
			],
			"Fant ikke svaret.",
		);
		await intern.action(ask, buildQuestion("Hei"));
		expect(getToolResults()).toEqual([
			expect.stringContaining("delete_everything"),
			expect.stringContaining("toString"),
			expect.stringContaining("Invalid input"),
			"Fant ingenting.",
		]);
	});
});

describe("searching the web", () => {
	const JOBS = "https://www.bekk.no/jobb";
	const NEWS = "https://avisen.no/bekk";
	const search = (query: string) => [{ name: "search_web", args: { query } }];
	const from = (url: string, title?: string) => ({
		type: "web_search_result_location",
		url,
		title,
	});

	it("sends only the search words, to Anthropic with one search, and cites the pages", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "referat", "Styret drøftet bedriften i lukket møte.");
		const { sent, getToolResults } = stubFakeModel(
			[{ name: "search_documents", args: { queries: ["bedriften"] } }],
			search("Bekk ansatte 12345678903"),
			{
				found: [
					{},
					{ text: "- Uten kilde\n- " },
					{ text: "Bekk har 600 ansatte", citations: [from(NEWS), from(NEWS)] },
					{ text: ".\n- Søk innen 10. januar" },
					{ text: "(4-8, 4-9)", citations: [from(JOBS, "Jobb i Bekk")] },
				],
			},
			`Bekk har 600 ansatte [2]. [Søk her](${JOBS}) [3], ikke [her](https://example.com).`,
		);
		const { answer } = await intern.action(ask, buildQuestion("Hva driver Bekk med?"));
		expect(sent[2]).toMatchObject({
			model: "anthropic/claude-haiku-5.5",
			provider: { only: ["anthropic"], data_collection: "deny" },
			tools: [{ name: "web_search", max_uses: 1 }],
		});
		expect(sent[2]?.messages).toHaveLength(1);
		expect(sent[2]?.messages[0]?.content).toMatch(/^Bekk ansatte (?!12345678903)/);
		expect(JSON.stringify(sent[2])).not.toMatch(/lukket møte|Hva driver Bekk/);
		expect(getToolResults()[1]).toBe(
			`[2] ${NEWS} (Nettet, avisen.no)\n${NEWS}\n- Bekk har 600 ansatte.\n\n[3] Jobb i Bekk (Nettet, bekk.no)\n${JOBS}\n- Søk innen 10. januar`,
		);
		expect(answer).toEqual({
			text: `Bekk har 600 ansatte [1]. [Søk her](${JOBS}) [2], ikke her.`,
			sources: [
				{ title: NEWS, url: NEWS, detail: "Nettet, avisen.no" },
				{ title: "Jobb i Bekk", url: JOBS, detail: "Nettet, bekk.no" },
			],
			toolCalls: [
				expect.objectContaining({ name: "search_documents" }),
				{
					id: "2",
					name: "search_web",
					detail: "Bekk ansatte [fjernet]",
					links: [
						{ title: NEWS, url: NEWS },
						{ title: "Jobb i Bekk", url: JOBS },
					],
				},
			],
		});
	});

	it("stops after three searches in one question", async () => {
		const { intern } = await setupIntern();
		const searchRound = [
			search("Bekk"),
			{ found: [{ text: "Funnet", citations: [from(JOBS, "Bekk")] }] },
		];
		const { sent, getToolResults } = stubFakeModel(
			...searchRound,
			...searchRound,
			...searchRound,
			search("Bekk"),
			"Ferdig.",
		);
		await intern.action(ask, buildQuestion("Søk mye"));
		expect(sent).toHaveLength(8);
		expect(getToolResults()[2]).toContain("Funnet");
		expect(getToolResults()[3]).toContain("ikke søke mer");
	});

	it("still answers when the search fails", async () => {
		const { intern } = await setupIntern();
		const { getToolResults } = stubFakeModel(search("Bekk"), 500, "Jeg fikk ikke søkt på nettet.");
		const { answer } = await intern.action(ask, buildQuestion("Hva driver Bekk med?"));
		expect(getToolResults()).toEqual([expect.stringContaining("Oppslaget feilet")]);
		expect(answer).toEqual({
			text: "Jeg fikk ikke søkt på nettet.",
			sources: [],
			toolCalls: [{ id: "1", name: "search_web", detail: "Bekk", outcome: "failed" }],
		});
	});

	it.each([
		{ name: "OpenRouter", billed: { cost: 0.0101 } },
		{
			name: "an own provider key",
			billed: { cost: 0, cost_details: { upstream_inference_cost: 0.0101 } },
		},
	])("logs what the search cost with $name, without the search words", async ({ billed }) => {
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		const usage = { input_tokens: 900, output_tokens: 80, ...billed };
		vi.stubGlobal("fetch", async () => Response.json({ content: [], usage }));
		await searchWeb("Bekk");
		expect(info.mock.calls).toEqual([
			[
				"Tokens for a web search",
				expect.objectContaining({ inputTokens: 900, outputTokens: 80, costUsd: 0.0101 }),
			],
		]);
		expect(JSON.stringify(info.mock.calls)).not.toContain("Bekk");
	});

	it("does not call the search without a key", async () => {
		vi.stubEnv("OPENROUTER_API_KEY", "");
		const { sent } = stubFakeModel("Aldri brukt");
		await expect(searchWeb("Bekk")).rejects.toThrow("OPENROUTER_API_KEY is missing");
		expect(sent).toHaveLength(0);
	});
});

describe("charts", () => {
	const chart = {
		kind: "bar",
		title: "Priser",
		unit: "kr",
		series: ["Pris"],
		points: [
			{ label: "Bedpres", values: [30_000] },
			{ label: "Annonse", values: [4500] },
		],
	};
	const search = [{ name: "search_documents", args: { queries: ["priser"] } }];
	const showChart = [{ name: "show_chart", args: chart }];

	async function setupPrices() {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "priser", "priser: bedpres 30 000 kr, annonse 4 500 kr.");
		return intern;
	}

	it("saves the chart with the answer", async () => {
		const intern = await setupPrices();
		stubFakeModel(search, showChart, "Bedpres koster mest [1].");
		const { answer, conversationId } = await intern.action(ask, buildQuestion("Vis prisene"));
		expect(answer).toMatchObject({ text: "Bedpres koster mest [1].", charts: [chart] });
		expect(answer.toolCalls?.[1]).toEqual({ id: "2", name: "show_chart", detail: "Priser" });
		const [turn] = await intern.query(api.assistant.conversations.turns, { conversationId });
		expect(turn?.answer.charts).toEqual([chart]);
	});

	it("draws the same figures again in the next question", async () => {
		const intern = await setupPrices();
		const line = { ...chart, kind: "line" };
		const { sent } = stubFakeModel(
			search,
			showChart,
			"",
			[{ name: "show_chart", args: line }],
			"Her.",
		);
		const { conversationId } = await intern.action(ask, buildQuestion("Vis prisene"));
		const { answer } = await intern.action(ask, {
			...buildQuestion("Vis det som en linje"),
			conversationId,
		});
		expect(answer.charts).toEqual([line]);
		const drawing = sent.at(-1)?.messages.find(({ role }) => role === "assistant");
		expect(String(drawing?.content).replaceAll(/\s/g, " ")).toBe(
			"(Diagram: Priser Bedpres: 30 000 kr Annonse: 4 500 kr)",
		);
	});

	it.each([
		["invented figures", showChart, "står ikke i det du har hentet"],
		["a broken chart", [{ name: "show_chart", args: { ...chart, series: [] } }], "series"],
	])("answers in text after %s", async (_name, call, problem) => {
		const { intern } = await setupIntern();
		const { getToolResults } = stubFakeModel(call, "Jeg finner ikke prisene.");
		const { answer } = await intern.action(ask, buildQuestion("Vis prisene"));
		expect(getToolResults()[0]).toContain(problem);
		expect(answer.charts).toBeUndefined();
		expect(answer.toolCalls?.[0]).toMatchObject({ name: "show_chart", outcome: "failed" });
	});
});

describe("checking the code", () => {
	const PATH = "packages/backend/convex/registrations.ts";
	const CODE = "export const ATTENDANCE_POINTS = { late: 1, no_show: 2 };";
	const TITLE = `${PATH} (Koden på GitHub)`;
	const steps = [
		[{ name: "search_code", args: { queries: ["attendance_points"] } }],
		[{ name: "read_code", args: { path: PATH } }],
	];

	function stubArchive(buildResponse: () => Response) {
		const model = fetch;
		vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) =>
			String(request[0]).startsWith(REPOSITORY_URL) ? buildResponse() : await model(...request),
		);
	}

	it("searches, reads and cites the file", async () => {
		const { intern } = await setupIntern();
		const { getToolResults } = stubFakeModel(...steps, "Du får to prikker [1].");
		stubArchive(() => new Response(buildCodeArchive({ [PATH]: CODE })));
		const { answer } = await intern.action(ask, buildQuestion("Hva koster det å ikke møte?"));
		expect(getToolResults()).toEqual([
			`[1] ${TITLE}\n1: ${CODE}`,
			`[1] ${TITLE}\nLinje 1 til 1 av 1\n${CODE}`,
		]);
		const link = { title: PATH, url: `${REPOSITORY_URL}/blob/main/${PATH}` };
		expect(answer).toEqual({
			text: "Du får to prikker [1].",
			sources: [{ ...link, detail: "Koden på GitHub" }],
			toolCalls: [
				{ id: "1", name: "search_code", detail: "attendance_points", links: [link] },
				{ id: "2", name: "read_code", detail: PATH, links: [link] },
			],
		});
	});

	it("still answers when GitHub is down", async () => {
		const { intern } = await setupIntern();
		const { getToolResults } = stubFakeModel(...steps, "Jeg fikk ikke sjekket koden.");
		stubArchive(() => new Response("", { status: 503 }));
		const { answer } = await intern.action(ask, buildQuestion("Hva koster det å ikke møte?"));
		expect(getToolResults()).toHaveLength(2);
		expect(getToolResults()[0]).toContain("Oppslaget feilet");
		expect(answer.text).toBe("Jeg fikk ikke sjekket koden.");
		expect(answer.toolCalls?.map(({ outcome }) => outcome)).toEqual(["failed", "failed"]);
	});
});

describe("progress", () => {
	const LONG = "Du må først booke stand, og det gjør du senest to uker før arrangementet i Escape.";
	const { current, stop } = api.assistant.progress;
	const buildQuestion = (question: string) => ({ question, questionId });
	const listProgress = (t: TestBackend) =>
		t.run(async (ctx) =>
			(await ctx.db.query("assistantProgress").collect()).map(
				({ _id, _creationTime, userId, ...progress }) => progress,
			),
		);
	const buildToolCall = (name: string, args: object = {}) => ({ name, args });

	it("follows the lookups, only for the one who asks, and is gone afterwards", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "Bedpresguide", "Slik holder du bedpres.");
		const otherUser = await insertMember(t, "internal", "other@ifinavet.no");
		stubFakeModel(
			[buildToolCall("search_documents", { queries: ["bedpres"] })],
			[buildToolCall("read_document", { number: 1 })],
			[buildToolCall("get_products")],
			"Slik [1].",
		);
		const model = fetch;
		const toolCallLog: (string | undefined)[][] = [];
		vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
			const progress = await intern.query(current, { questionId });
			toolCallLog.push(
				(progress?.draft?.toolCalls ?? []).map(({ name, detail }) => detail ?? name),
			);
			expect(await asUser(t, otherUser).query(current, { questionId })).toBeNull();
			return await model(...request);
		});
		const { answer, turnId } = await intern.action(
			ask,
			buildQuestion("Hvordan holder jeg en bedpres?"),
		);
		expect(toolCallLog).toEqual([
			[],
			["bedpres"],
			["bedpres", "Bedpresguide"],
			["bedpres", "Bedpresguide", "get_products"],
		]);
		expect(answer.toolCalls?.[1]).toMatchObject({
			name: "read_document",
			detail: "Bedpresguide",
			links: [{ title: "Bedpresguide" }],
		});
		expect(await listProgress(t)).toEqual([{ questionId, turnId }]);
		expect(await intern.query(current, { questionId })).toBeNull();
	});

	it("shows the answer while it is written, with finished links and sources", async () => {
		const { t, intern } = await setupIntern();
		await insertDocument(t, "guide", "Book stand: https://nettskjema.no/a/63288");
		const start = "Du må først booke stand, og det gjør du senest to uker før arrangementet [1]. ";
		const parts = [
			"Kort.",
			start,
			"**Husk",
			" rom** [Book",
			" stand](https://nett",
			"skjema.no/a/63288) nå.",
		];
		stubFakeModel([buildToolCall("search_documents", { queries: ["stand"] })]);
		const model = fetch;
		const draftTexts: (string | undefined)[] = [];
		const checkDraft = async () => {
			vi.advanceTimersByTime(1000);
			const row = await intern.query(current, { questionId });
			if (row?.draft?.text) expect(row.draft.sources.map(({ title }) => title)).toEqual(["guide"]);
			expect(row?.draft?.toolCalls).toHaveLength(1);
			draftTexts.push(row?.draft?.text);
		};
		vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
			if (vi.mocked(model).mock.calls.length === 0) return await model(...request);
			const left = [...parts];
			return new Response(
				new ReadableStream(
					{
						async pull(controller) {
							await checkDraft();
							const content = left.shift();
							const next = buildDelta(
								content === undefined ? {} : { content },
								content ? null : "stop",
							);
							controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(next)}\n\n`));
							if (content === undefined) controller.close();
						},
					},
					{ highWaterMark: 0 },
				),
			);
		});
		const { answer } = await intern.action(ask, buildQuestion("Hvordan booker jeg stand?"));
		const shown = `Kort.${start.trim()}`;
		expect(new Set(draftTexts)).toEqual(new Set(["", shown, `${shown} **Husk rom**`]));
		expect(answer.text).toBe(
			`${shown} **Husk rom** [Book stand](https://nettskjema.no/a/63288) nå.`,
		);
	});

	it.each([
		["Kort.", null],
		[`${LONG} **Husk`, `${LONG} **Husk**`],
		[`${LONG} [Book stand](https://nett`, LONG],
		[`${LONG} [Book`, LONG],
		[`${LONG} [Book stand](https://nettskjema.no)`, `${LONG} [Book stand](https://nettskjema.no)`],
	])("shows only finished links and bold text in %s", (text, shown) => {
		expect(prepareDraft(text)).toBe(shown);
	});

	it.each([
		["stops with an error", { error: { message: "overloaded" }, choices: [] }],
		["just ends", buildDelta({ content: " og" })],
	])("does not take half an answer for a whole one when the model %s", async (_, last) => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel([buildDelta({ content: "Straffepils ble vedtatt" }), last]);
		const refusal = getRefusalMessage(intern.action(ask, buildQuestion("Hei")));
		expect(await skipDelays(refusal)).toContain("svarer ikke akkurat nå");
		expect(sent).toHaveLength(3);
		expect(await listProgress(t)).toEqual([
			{ questionId, error: expect.stringContaining("svarer ikke akkurat nå") },
		]);
	});

	it("gives up when the model stops writing", async () => {
		const { intern } = await setupIntern();
		vi.stubGlobal("fetch", async () => {
			const firstChunk = `data: ${JSON.stringify(buildDelta({ content: LONG }))}\n\n`;
			return new Response(
				new ReadableStream({
					start: (controller) => controller.enqueue(new TextEncoder().encode(firstChunk)),
				}),
			);
		});
		const askedAt = Date.now();
		const refusal = getRefusalMessage(intern.action(ask, buildQuestion("Hei")));
		expect(await skipDelays(refusal, 1000)).toContain("svarer ikke akkurat nå");
		expect(Date.now() - askedAt).toBeLessThan(5 * MINUTE_MS);
	});

	it("is gone when the question fails, but not the progress of another question", async () => {
		const { t, user, intern } = await setupIntern();
		stubFakeModel([buildToolCall("list_documents")], 503);
		await skipDelays(getRefusalMessage(intern.action(ask, buildQuestion("Hei"))));
		expect(await intern.query(current, { questionId })).toBeNull();
		const { start, report, fail } = internal.assistant.progress;
		const draft = { text: "Utkast", sources: [] };
		for (const id of ["other", "failing"]) {
			await t.mutation(start, { userId: user._id, questionId: id });
			await t.mutation(report, { userId: user._id, questionId: id, draft });
		}
		await t.mutation(fail, { userId: user._id, questionId: "failing", error: "Feil." });
		await t.mutation(report, { userId: user._id, questionId: "failing", draft });
		expect(await intern.query(current, { questionId: "other" })).toEqual({ draft });
		expect(await intern.query(current, { questionId: "failing" })).toBeNull();
		expect((await listProgress(t)).at(-1)).toEqual({ questionId: "failing", error: "Feil." });
	});

	it.each([
		["before the first lookup", 0],
		["after a lookup", 1],
		["just before the answer is finished", 2],
	])("cancels the model and saves nothing when stopped %s", async (_, stopAt) => {
		const { t, intern } = await setupIntern();
		const { sent } = stubFakeModel(
			[buildToolCall("list_documents")],
			[buildToolCall("get_products")],
			LONG,
		);
		const model = fetch;
		vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
			if (sent.length === stopAt) await intern.mutation(stop, { questionId });
			if (sent.length === stopAt && stopAt < 2) {
				await vi.advanceTimersByTimeAsync(1000);
				init.signal?.throwIfAborted();
			}
			return await model(url, init);
		});
		expect(await getRefusalMessage(intern.action(ask, buildQuestion("Hei")))).toContain("stoppet");
		expect(sent).toHaveLength(stopAt < 2 ? stopAt : 3);
		expect(await intern.query(api.assistant.conversations.list, {})).toEqual([]);
		expect(await listProgress(t)).toEqual([{ questionId, stopped: true }]);
	});

	it("only stops your own question", async () => {
		const { t, intern } = await setupIntern();
		const otherUser = await insertMember(t, "internal", "other@ifinavet.no");
		stubFakeModel("Ferdig svar.");
		await asUser(t, otherUser).mutation(stop, { questionId });
		const { answer } = await intern.action(ask, buildQuestion("Hei"));
		expect(answer.text).toBe("Ferdig svar.");
	});
});

describe("Bifrost sources", () => {
	it("gives resources, but never unpublished ones", async () => {
		const { t, intern } = await setupIntern();
		await t.run(async (ctx) => {
			const resource = { excerpt: "", updatedAt: Date.now() };
			await ctx.db.insert("resources", {
				...resource,
				title: "Kaffeguide",
				content:
					'<p><strong>Slik</strong> lager du kaffe &amp; te: <a href="https://nettskjema.no/a/1">skjema</a></p>',
				published: true,
			});
			await ctx.db.insert("resources", {
				...resource,
				title: "Utkast",
				content: "<p>Hemmelig kaffe</p>",
				published: false,
			});
		});
		const { getToolResults } = stubFakeModel(
			[
				{ name: "search_documents", args: { queries: ["kaffe"] } },
				{ name: "list_documents", args: {} },
			],
			"Se guiden [1].",
		);
		const { answer } = await intern.action(ask, buildQuestion("Hvordan lager jeg kaffe?"));
		expect(answer.sources[0]?.url).toMatch(/\/resources\//);
		expect(getToolResults()[0]).toContain(
			"Slik lager du kaffe & te: skjema https://nettskjema.no/a/1",
		);
		expect(getToolResults().join()).not.toMatch(/Utkast|Hemmelig/);
	});

	it("puts resources before equally good documents, also within an area", async () => {
		const { t } = await setupIntern();
		await insertDocument(t, "Gammel guide", "Slik bestiller du pizza.");
		await t.run((ctx) =>
			ctx.db.insert("resources", {
				title: "Bestille mat",
				content: "<p>Slik bestiller du pizza.</p>",
				excerpt: "",
				published: true,
				owner: "Bedriftskontakt",
				updatedAt: Date.parse("2026-12-01T12:00:00Z"),
				reviewedAt: Date.parse("2026-11-01T12:00:00Z"),
			}),
		);
		for (const area of [undefined, "boardMeetings" as const]) {
			const documents = await t.query(internal.assistant.library.search, {
				queries: ["pizza"],
				area,
			});
			expect(documents.map(({ title }) => title)).toEqual(["Bestille mat", "Gammel guide"]);
			expect(documents[0]?.detail).toBe(
				"Ressurser i Bifrost, ansvarlig Bedriftskontakt, gjennomgått 01.11.2026, sist endret 01.12.2026",
			);
		}
	});

	it("lists the resources that were changed last first", async () => {
		const { t } = await setupIntern();
		await t.run(async (ctx) => {
			for (const [title, updatedAt] of [
				["Endret sist", 2],
				["Laget sist", 1],
			] as const)
				await ctx.db.insert("resources", {
					title,
					updatedAt,
					content: "",
					excerpt: "",
					published: true,
				});
		});
		const documents = await t.query(internal.assistant.library.list, {});
		expect(documents.map(({ title }) => title)).toEqual(["Endret sist", "Laget sist"]);
	});

	it("gives positions, shared addresses, prices and events, but no private contact details", async () => {
		const { t, companyId, user, intern } = await setupIntern();
		await insertInternal(t, user._id, "Bedriftskontakt", {
			positionId: await insertPosition(t, "Bedriftskontakt", { email: "bedrift@ifinavet.no" }),
			contact: { phone: "41234567" },
		});
		const groupId = await t.run((ctx) =>
			ctx.db.insert("internalGroups", {
				name: "Webgruppa",
				description: "Lager nettsidene",
				email: "web@ifinavet.no",
			}),
		);
		const member = await insertUser(t, "member@ifinavet.no");
		await insertInternal(t, member._id, NO_POSITION, { groupId });
		await insertEvent(t, companyId, {
			title: "Bedpres med Testbedrift",
			eventStart: Date.parse("2027-02-09T16:00:00Z"),
			registrationOpens: Date.parse("2027-02-02T11:00:00Z"),
		});
		await t.run((ctx) =>
			ctx.db.insert("products", {
				name: "Ordinær bedpres",
				shortDescription: "",
				longDescription: "",
				category: "event",
				unitPriceOre: 3_000_000,
				vatRate: 25,
				sortOrder: 1,
				active: true,
			}),
		);
		const { getToolResults } = stubFakeModel(
			[
				{ name: "get_organization", args: {} },
				{ name: "get_products", args: {} },
				{ name: "get_events", args: { semester: "vår", year: 2027 } },
			],
			"Ok [1][2][3].",
		);
		await intern.action(ask, buildQuestion("Hvem, hva og når?"));
		const [organization, products, events] = getToolResults();
		expect(parseRows(organization)).toEqual([
			{
				internals: 2,
				board: [
					{ position: "Bedriftskontakt", name: "Test Testesen", email: "bedrift@ifinavet.no" },
				],
				groups: [
					{
						name: "Webgruppa",
						description: "Lager nettsidene",
						email: "web@ifinavet.no",
						internals: 1,
					},
				],
			},
		]);
		expect(organization).not.toContain("41234567");
		expect(parseRows(products)[0]).toMatchObject({
			name: "Ordinær bedpres",
			unitPriceOre: expect.stringMatching(/^30\s000\skr$/),
		});
		expect(parseRows(events)[0]).toMatchObject({
			title: "Bedpres med Testbedrift",
			companyName: "Testbedrift",
			eventStart: "09.02.2027 17:00",
			registrationOpens: "02.02.2027 12:00",
		});
	});
});

describe("contact details of members", () => {
	async function setupMembers() {
		const { t, intern } = await setupIntern();
		const groupId = await t.run((ctx) =>
			ctx.db.insert("internalGroups", { name: "Webgruppa", description: "" }),
		);
		const leader = await insertUser(t, "kari@student.invented", {
			firstName: "Kari Anne",
			lastName: "Østby",
		});
		await insertInternal(t, leader._id, "Leder", {
			contact: {
				phone: "+4741234567",
				birthDate: "2002-02-28",
				privateEmail: "kari@privat.invented",
				cardNumber: "1234567",
			},
		});
		await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				userId: leader._id,
				workspaceEmail: "kari@ifinavet.no",
				uioEmail: "karios@uio.invented",
				stage: "active",
				google: "existing",
				updatedAt: 1,
			}),
		);
		const developer = await insertUser(t, "ola@ifinavet.no", {
			firstName: "Åse",
			lastName: "Våge".normalize("NFD"),
		});
		await insertInternal(t, developer._id, NO_POSITION, { groupId });
		await insertUser(t, "student@student.invented", { firstName: "Kari", lastName: "Student" });
		return { t, intern };
	}

	async function findMembers(search: string, isChannel = false) {
		const { intern } = await setupMembers();
		const { getToolResults } = stubFakeModel(
			[{ name: "get_members", args: { search } }],
			"Ok [1].",
		);
		await intern.action(ask, { ...buildQuestion("Hva er adressen?"), isChannel });
		return getToolResults()[0] ?? "";
	}

	const leader = { name: "Kari Anne Østby", position: "Leder", email: "kari@ifinavet.no" };
	const developer = {
		name: `Åse ${"Våge".normalize("NFD")}`,
		position: NO_POSITION,
		group: "Webgruppa",
		email: "ola@ifinavet.no",
	};

	it.each([
		["first name", "kari", [{ ...leader, phone: "+4741234567" }]],
		["full name in any case", "KARI østby", [{ ...leader, phone: "+4741234567" }]],
		["decomposed letters", "åse".normalize("NFD"), [developer]],
		["a name stored decomposed", "våge", [developer]],
		["position", "leder", [{ ...leader, phone: "+4741234567" }]],
		["group", "webgruppa", [developer]],
	])("finds members by %s", async (_name, search, expected) => {
		expect(parseRows(await findMembers(search))).toEqual(expected);
	});

	it.each([
		["a student", "student"],
		["the end of a name", "stby"],
		["punctuation only", "?"],
	])("finds nobody for %s", async (_name, search) => {
		expect(await findMembers(search)).toBe("Fant ingenting.");
	});

	it("leaves out the phone number in a channel", async () => {
		expect(parseRows(await findMembers("kari", true))).toEqual([leader]);
	});

	it("never gives private fields", async () => {
		expect(await findMembers("kari")).not.toMatch(
			/birthDate|2002|privat|cardNumber|"1234567"|uio|student/,
		);
	});

	it("refuses a caller without access", async () => {
		const { t } = await setupMembers();
		const student = await insertUser(t, "utenfor@student.invented");
		const { sent } = stubFakeModel([{ name: "get_members", args: { search: "kari" } }], "Ok.");
		expect(
			await getRefusalMessage(asUser(t, student).action(ask, buildQuestion("Hvem er Kari?"))),
		).toContain("Unauthorized");
		expect(sent).toEqual([]);
	});
});

describe("pages in Bifrost", () => {
	const listing = {
		type: "Internship" as const,
		teaser: "",
		description: "",
		applicationUrl: "https://example.com",
		published: true,
		deadline: Date.parse("2027-01-15T11:00:00Z"),
		contactIds: [],
	};

	async function setupHistory() {
		const { t, companyId, user, intern } = await setupIntern();
		const eventStart = Date.parse("2026-10-20T16:00:00Z");
		const eventId = await insertEvent(t, companyId, {
			title: "Høstbedpres",
			eventStart,
			registrationOpens: Date.parse("2026-10-05T10:00:00Z"),
			participationLimit: 4,
			product: {
				productId: await getProductId(t, "regularEvent"),
				name: "Ordinær bedpres",
				unitPriceOre: 3_000_000,
				vatRate: 25,
			},
		});
		const [came, missed] = [
			await insertUser(t, "kom@student.no", { lastName: "Deltakersen" }),
			await insertUser(t, "uteble@student.no", { lastName: "Deltakersen" }),
		];
		await t.run(async (ctx) => {
			for (const [userId, attendanceStatus] of [
				[came._id, "confirmed"],
				[missed._id, "no_show"],
			] as const)
				await ctx.db.insert("registrations", {
					eventId,
					userId,
					status: "registered",
					registrationTime: eventStart - 1000,
					attendanceStatus,
				});
			await ctx.db.insert("eventOrganizers", { eventId, userId: user._id, role: "hovedansvarlig" });
			const campaignId = await ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "closed",
				opensAt: eventStart,
				closesAt: eventStart + 1,
				generation: 1,
			});
			const question = { required: true, answered: 2 };
			await ctx.db.insert("feedbackReports", {
				campaignId,
				eventId,
				eventTitle: "Høstbedpres",
				eventStart,
				companyName: "Testbedrift",
				recipientEmail: "kontakt@testbedrift.no",
				status: "approved",
				questions: [
					{
						...question,
						key: "satisfaction",
						type: "rating",
						label: "Hvor fornøyd var du?",
						buckets: [
							{ value: "4", label: "4", count: 1 },
							{ value: "5", label: "5", count: 1 },
						],
					},
					{ ...question, key: "comment", type: "text", label: "Noe mer?", buckets: [] },
				],
				totalResponses: 2,
				buildCursor: null,
				revision: 1,
				retentionAt: Date.now() + 1_000_000,
			});
			await refreshEventStats(ctx, eventId);
		});
		return { t, companyId, intern };
	}

	const runLookups = async (
		intern: Awaited<ReturnType<typeof setupIntern>>["intern"],
		...calls: { name: string; args: object }[]
	) => {
		const { getToolResults } = stubFakeModel(calls, "Ok [1].");
		const { answer } = await intern.action(ask, buildQuestion("Hva viser Bifrost?"));
		return { results: getToolResults(), sources: answer.sources };
	};
	const autumn = { semester: "høst", year: 2026 };
	const normalizeSpaces = (text = "") => text.replaceAll(/[^\S\n]/g, " ");

	it("gives statistics per semester", async () => {
		const { intern } = await setupHistory();
		const { results, sources } = await runLookups(intern, { name: "get_statistics", args: {} });
		expect(sources[0]?.url).toMatch(/\/insight$/);
		expect(parseRows(normalizeSpaces(results[0]))[0]).toEqual({
			plannedSemester: "Våren 2027",
			lowEvents: 0,
			highEvents: 0,
			confirmedEvents: 0,
			undecidedCompanies: 0,
			bookedOre: "0 kr",
			confirmedListings: 0,
			confirmedOre: "0 kr",
			offerLowOre: "0 kr",
			offerHighOre: "0 kr",
		});
		expect(parseRows(normalizeSpaces(results[0]))[1]).toMatchObject({
			semester: expect.stringMatching(/^høsten 2026$/i),
			finished: true,
			eventsHeld: 1,
			registered: 2,
			seats: 4,
			attendance: { rate: "50 %", attended: 1, seats: 2 },
			satisfaction: { average: "4,5 av 5", answers: 2 },
			salesOre: "30 000 kr",
			products: [{ name: "Ordinær bedpres", ore: "30 000 kr", quantity: 1 }],
		});
	});

	it("gives what is planned for the running semester and the next", async () => {
		const { t, companyId, intern } = await setupIntern();
		const springId = await insertSemester(t);
		const autumnId = await insertSemester(t, { term: "autumn" });
		const product = { productId: await getProductId(t, "regularEvent"), name: "Bedpres" };
		for (const day of ["2027-02-09", "2027-02-16", "2027-04-13"]) {
			const eventStart = Date.parse(`${day}T16:00:00Z`);
			const eventId = await insertEvent(t, companyId, { eventStart, product });
			await t.run((ctx) => refreshEventStats(ctx, eventId));
		}
		await insertApplication(t, springId, { status: "offer_sent" });
		await insertApplication(t, autumnId, { status: "confirmed", assignedDate: "2027-09-07" });
		vi.setSystemTime("2027-03-01T10:00:00Z");
		const { results } = await runLookups(intern, { name: "get_statistics", args: {} });
		expect(parseRows(results[0]).slice(0, 3)).toMatchObject([
			{
				plannedSemester: "Våren 2027",
				applicationDeadline: "2026-12-04",
				lowEvents: 3,
				highEvents: 4,
				confirmedEvents: 1,
				undecidedCompanies: 1,
			},
			{ plannedSemester: "Høsten 2027", lowEvents: 1, highEvents: 1 },
			{ semester: "Våren 2027", finished: false, eventsHeld: 2 },
		]);
	});

	async function seedPrograms(t: TestBackend, companyId: Id<"companies">) {
		const day = Date.parse("2026-10-20T16:00:00Z");
		const event = { eventStart: day, registrationOpens: day - 1, participationLimit: 100 };
		const recordedId = await insertEvent(t, companyId, event);
		const unrecordedId = await insertEvent(t, companyId, event);
		await t.run(async (ctx) => {
			const addStudents = async (
				studyProgram: string,
				count: number,
				eventId?: Id<"events">,
				attendanceStatus?: "confirmed" | "no_show",
				status: "registered" | "waitlist" = "registered",
			) => {
				for (let index = 0; index < count; index++) {
					const userId = await ctx.db.insert("users", {
						email: "deltaker@student.no",
						firstName: "Test",
						lastName: "Deltakersen",
						image: "",
						externalId: `${studyProgram}-${eventId}-${attendanceStatus}-${status}-${index}`,
						locked: false,
					});
					await ctx.db.insert("students", {
						userId,
						studyProgram,
						year: 4,
						degree: "Master",
					});
					if (eventId)
						await ctx.db.insert("registrations", {
							eventId,
							userId,
							status,
							registrationTime: day - 1,
							attendanceStatus,
						});
				}
			};
			await addStudents("Data science", 2, recordedId, "confirmed");
			await addStudents("Data science", 3, recordedId, "no_show");
			await addStudents("Data science", 1, unrecordedId);
			await addStudents("Data science", 1, recordedId, undefined, "waitlist");
			await addStudents("Data science", 18);
			await addStudents("Informatikk: design, bruk og interaksjon", 18, recordedId, "confirmed");
			await addStudents("Informatikk: design, bruk og interaksjon", 6, recordedId, "no_show");
			await addStudents("Informatikk: språkteknologi", 20);
			await addStudents("Computational science", 1, recordedId, "no_show");
			await addStudents("Computational science", 18);
			await addStudents("Enkeltemne(r)", 21);
			await refreshEventStats(ctx, recordedId);
			await refreshEventStats(ctx, unrecordedId);
		});
	}

	it("gives reach per study programme, without figures for small groups or students", async () => {
		const { t, companyId, intern } = await setupIntern();
		await seedPrograms(t, companyId);
		const call = { name: "get_study_programs", args: {} };
		const { results, sources } = await runLookups(intern, call);
		const text = normalizeSpaces(results[0]);
		expect(sources[0]).toMatchObject({
			title: "Studieprogram høsten 2026",
			url: expect.stringMatching(/\/insight\?tab=studenter$/),
		});
		expect(text).toContain("Studieprogram høsten 2026");
		expect(parseRows(text)).toEqual([
			{ finished: true, tooFewStudents: ["Enkeltemne(r)", "Computational science"] },
			{
				program: "Språkteknologi",
				students: 20,
				attendedShare: "0 %",
				attended: 0,
				missed: 0,
				undecided: 0,
				notRegistered: 20,
			},
			{
				program: "Data science",
				students: 25,
				attendedShare: "8 %",
				attended: 2,
				missed: 3,
				undecided: 1,
				notRegistered: 19,
			},
			{
				program: "Design, bruk og interaksjon",
				students: 24,
				attendedShare: "75 %",
				attended: 18,
				missed: 6,
				undecided: 0,
				notRegistered: 0,
				seats: 24,
				seatsAttended: 18,
			},
		]);
		expect(text).not.toMatch(/Deltakersen|student\.no/);

		vi.setSystemTime("2026-11-20T10:00:00Z");
		const { results: running } = await runLookups(intern, call);
		expect(parseRows(running[0])[0]).toMatchObject({ finished: false });
	});

	it("refuses study programme figures without an internal role", async () => {
		const { t } = await setupIntern();
		const student = asUser(t, await insertUser(t, "student@uio.no"));
		for (const caller of [t, student])
			expect(
				await getRefusalMessage(
					caller.run((ctx) =>
						LOOKUPS.get_study_programs?.find(ctx as unknown as ActionCtx, {}, false),
					),
				),
			).toContain("Unauthorized");
	});

	it("gives earlier events with who is responsible, but never who took part or what they wrote", async () => {
		const { t, intern } = await setupHistory();
		const semesterId = await insertSemester(t);
		await insertApplication(t, semesterId, { orgNumber: "123456789" });
		const { results } = await runLookups(
			intern,
			{ name: "get_events", args: autumn },
			{ name: "get_companies", args: {} },
			{ name: "get_companies", args: { name: "testbedrift" } },
			{ name: "get_event_feedback", args: { ...autumn, about: "høstbedpres" } },
		);
		const [events, companies, company, feedback] = results.map((text) =>
			parseRows(normalizeSpaces(text)),
		);
		expect(events?.[0]).toMatchObject({
			title: "Høstbedpres",
			eventStart: "20.10.2026 18:00",
			registeredCount: 2,
			participationLimit: 4,
			leadName: expect.stringContaining("Testesen"),
		});
		expect(companies?.[1]).toMatchObject({
			name: "Testbedrift",
			events: 1,
			lastEvent: "20.10.2026 18:00",
			attendance: "50 %",
			wantedShare: "50 %",
			applicationState: "Søknad til behandling",
		});
		expect(company?.[0]?.history).toEqual([
			{ at: "20.10.2026 18:00", label: "Arrangement: Høstbedpres", detail: "Publisert" },
		]);
		expect(feedback?.[0]?.questions).toEqual([
			{
				question: "Hvor fornøyd var du?",
				answers: [
					{ label: "4", count: 1 },
					{ label: "5", count: 1 },
				],
			},
		]);
		expect(results.join()).not.toMatch(/Noe mer|Deltakersen|kontakt@|student\.no|Søknad,/);
	});

	it("gives results per held event, and tells unknown from zero", async () => {
		const { t, companyId, intern } = await setupIntern();
		const users = await Promise.all(
			["ada", "bo", "cy"].map((name) => insertUser(t, `${name}@student.no`)),
		);
		const seedEvent = async (
			title: string,
			openingDay: string,
			eventDay: string,
			attendance: ("confirmed" | "no_show" | undefined)[],
			participationLimit = 2,
		) => {
			const registrationOpens = Date.parse(`${openingDay}T10:00:00Z`);
			const eventStart = Date.parse(`${eventDay}T16:00:00Z`);
			const eventId = await insertEvent(t, companyId, {
				title,
				registrationOpens,
				eventStart,
				participationLimit,
			});
			await t.run(async (ctx) => {
				for (const [index, attendanceStatus] of attendance.entries()) {
					const user = users[index];
					if (user)
						await ctx.db.insert("registrations", {
							eventId,
							userId: user._id,
							status: "registered",
							registrationTime: registrationOpens + index * 60_000,
							attendanceStatus,
						});
				}
				const cancelled = users[2];
				if (title === "Fullt" && cancelled) {
					const entry = { eventId, userId: cancelled._id };
					await ctx.db.insert("registrationLog", {
						...entry,
						change: "registered",
						at: registrationOpens + 120_000,
					});
					await ctx.db.insert("registrationLog", {
						...entry,
						change: "unregistered",
						fromStatus: "registered",
						at: eventStart - 3_600_000,
					});
				}
				const invited = users[1];
				if (title === "Alle kom" && invited)
					await ctx.db.insert("registrations", {
						eventId,
						userId: invited._id,
						status: "pending",
						registrationTime: registrationOpens,
					});
				await refreshEventStats(ctx, eventId);
			});
		};
		await seedEvent("Fullt", "2026-10-05", "2026-10-20", ["confirmed", "no_show"]);
		await seedEvent("Uført", "2026-10-06", "2026-10-21", ["confirmed", undefined], 5);
		await seedEvent("Alle kom", "2026-10-07", "2026-10-22", ["confirmed"], 5);
		await seedEvent("Før loggen", "2026-08-20", "2026-09-10", ["no_show"]);
		await seedEvent("Kommende", "2026-12-20", "2026-12-30", [undefined]);

		const { results } = await runLookups(intern, { name: "get_events", args: autumn });
		const resultByTitle = Object.fromEntries(
			parseRows(results[0]).map(
				({ title, registeredCount, attendance, lateCancellations, filledAt }) => [
					title,
					{ registeredCount, attendance, lateCancellations, filledAt },
				],
			),
		);
		expect(resultByTitle).toEqual({
			Fullt: {
				registeredCount: 2,
				attendance: { attended: 1, noShows: 1 },
				lateCancellations: 1,
				filledAt: "05.10.2026 12:01",
			},
			Uført: {
				registeredCount: 2,
				attendance: "ikke ført",
				lateCancellations: 0,
				filledAt: "aldri",
			},
			"Alle kom": {
				registeredCount: 1,
				attendance: { attended: 1, noShows: 0 },
				lateCancellations: 0,
				filledAt: "aldri",
			},
			"Før loggen": { registeredCount: 1, attendance: { attended: 0, noShows: 1 } },
			Kommende: { registeredCount: 1 },
		});
		expect(results.join()).not.toContain("student.no");
	});

	it("compares events and says which values exist", async () => {
		const { intern } = await setupHistory();
		const buildFilters = (value: string) => [{ dimension: "weekday", values: [value] }];
		const { results, sources } = await runLookups(
			intern,
			{ name: "get_event_figures", args: { groupBy: ["weekday", "company"] } },
			{
				name: "get_event_figures",
				args: { groupBy: ["company"], filters: buildFilters("Fredag") },
			},
			{ name: "get_event_figures", args: { groupBy: ["company"], filters: buildFilters("Idag") } },
		);
		expect(parseRows(normalizeSpaces(results[0]))).toEqual([
			{ groups: 1, shown: 1 },
			expect.objectContaining({
				weekday: "Tirsdag",
				company: "Testbedrift",
				seats: 4,
				wanted: 2,
				wantedShare: "50 %",
				unusedSeats: 2,
			}),
		]);
		expect(results[1]).toBe("Fant ingenting.");
		expect(results[2]).toContain("Velg blant: Mandag, Tirsdag");
		expect(sources).toHaveLength(1);
	});

	it("gives job listings and the semester plan", async () => {
		const { t, companyId, intern } = await setupIntern();
		const semesterId = await insertSemester(t);
		await t.run(async (ctx) => {
			await ctx.db.insert("semesterDates", { semesterId, date: "2027-02-09" });
			await ctx.db.insert("semesterDates", {
				semesterId,
				date: "2027-02-11",
				closedLabel: "Karrieredag",
			});
			await ctx.db.insert("jobListings", { ...listing, title: "Sommerjobb", company: companyId });
			await ctx.db.insert("jobListings", {
				...listing,
				title: "Gammel sommerjobb",
				company: companyId,
				deadline: Date.parse("2024-01-15T11:00:00Z"),
				published: false,
				importKey: "annonse-1",
			});
		});
		const { results } = await runLookups(
			intern,
			{ name: "get_job_listings", args: {} },
			{ name: "get_semester_plan", args: { semester: "vår", year: 2027 } },
			{ name: "get_semester_plan", args: { semester: "vår", year: 2031 } },
		);
		expect(parseRows(results[0])).toEqual([
			{
				title: "Sommerjobb",
				companyName: "Testbedrift",
				type: "Internship",
				deadline: "15.01.2027 12:00",
				published: true,
			},
			{
				title: "Gammel sommerjobb",
				companyName: "Testbedrift",
				type: "Internship",
				deadline: "15.01.2024 12:00",
				published: false,
				archived: true,
			},
		]);
		expect(parseRows(results[1])).toEqual([
			{
				applicationPeriod: "åpen",
				applicationDeadline: "2026-12-04",
				dates: [{ date: "2027-02-09" }, { date: "2027-02-11", closedLabel: "Karrieredag" }],
				events: [],
				applicationCounts: {},
				applications: [],
				applicationNotice: expect.stringContaining("bare aktive søknader"),
			},
		]);
		expect(results[2]).toBe("Fant ingenting.");
	});

	it.each([
		["Spør Odin", false],
		["a channel", true],
	])("gives the contacts of a company in %s", async (_, isChannel) => {
		const { t, companyId, intern } = await setupIntern();
		const contact = { name: "Kari Eksempel", email: "kari@example.test" };
		const phone = "+4740000000";
		await t.run((ctx) => ctx.db.insert("companyContacts", { companyId, ...contact, phone }));
		const { getToolResults } = stubFakeModel(
			[{ name: "get_companies", args: { name: "testbedrift" } }],
			"Ok [1].",
		);
		await intern.action(ask, { ...buildQuestion("Hvem er kontaktpersonen?"), isChannel });
		expect(parseRows(getToolResults()[0])[0]?.contacts).toEqual([
			isChannel ? contact : { ...contact, phone },
		]);
	});

	it("gives the orders that wait for an answer", async () => {
		const { t, companyId, intern } = await setupIntern();
		const productId = await getProductId(t, "regularEvent");
		await t.run(async (ctx) => {
			const order = {
				companyId,
				productId,
				productName: "Stillingsannonse",
				startup: false,
				quantity: 2,
				priceOre: 500_000,
				contact: { name: "Ada Eksempel", email: "ada@example.test" },
				confirmedAt: Date.now(),
			};
			for (const status of ["confirmed", "published"] as const)
				await ctx.db.insert("jobListingOrders", {
					...order,
					status,
					reference: `JOB-${status}`,
					submissionId: status,
				});
		});
		const { results } = await runLookups(intern, { name: "get_job_listings", args: {} });
		const [, orders] = (results[0] ?? "").split("\n\n");
		expect(orders).toContain("Bestillinger som venter på svar");
		expect(parseRows(orders)).toEqual([
			{
				companyName: "Testbedrift",
				reference: "JOB-confirmed",
				quantity: 2,
				confirmedAt: "29.12.2026 11:00",
				newCompany: false,
			},
		]);
	});

	it("answers without a lookup that fails", async () => {
		const { t, companyId, intern } = await setupIntern();
		await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				...listing,
				title: "Ugyldig frist",
				company: companyId,
				deadline: Number.MAX_SAFE_INTEGER,
			}),
		);
		const { results } = await runLookups(
			intern,
			{ name: "get_job_listings", args: {} },
			{ name: "get_products", args: {} },
		);
		expect(results[0]).toContain("Oppslaget feilet");
		expect(results[1]).toContain("Produkter og priser");
	});
});

describe("limits", () => {
	it("refuses people without a role before calling the model", async () => {
		const { t } = await setup();
		const { sent } = stubFakeModel("Nei.");
		const student = asUser(t, await insertUser(t, "student@uio.no"));
		for (const caller of [t, student])
			expect(await getRefusalMessage(caller.action(ask, buildQuestion("Hei")))).toContain(
				"Unauthorized",
			);
		expect(sent).toEqual([]);
	});

	it("refuses an empty and a very long question", async () => {
		const { intern } = await setupIntern();
		stubFakeModel("Hei.");
		expect(await getRefusalMessage(intern.action(ask, buildQuestion("  ")))).toBe(
			"Skriv et spørsmål.",
		);
		expect(await getRefusalMessage(intern.action(ask, buildQuestion("a".repeat(2001))))).toContain(
			"høyst 2000 tegn",
		);
	});

	it("limits how much one person can ask", async () => {
		const { intern } = await setupIntern();
		stubFakeModel("Hei.");
		for (let count = 0; count < 30; count++) await intern.action(ask, buildQuestion("Hei"));
		expect(await getRefusalMessage(intern.action(ask, buildQuestion("Hei")))).toContain(
			"spurt mye",
		);
	});

	it("says what is wrong when the model cannot be used", async () => {
		const { intern } = await setupIntern();
		const getRefusal = () => getRefusalMessage(intern.action(ask, buildQuestion("Hei")));
		stubFakeModel("Hei.");
		vi.stubEnv("OPENROUTER_API_KEY", undefined);
		expect(await getRefusal()).toContain("får ikke brukt språkmodellen");
		vi.stubEnv("OPENROUTER_API_KEY", "key");
		stubFakeModel(402);
		expect(await getRefusal()).toContain("får ikke brukt språkmodellen");
		stubFakeModel(503);
		expect(await skipDelays(getRefusal())).toContain("svarer ikke akkurat nå");
	});
});

describe("suggesting changes", () => {
	const request = {
		action: "events.setChecklistStep",
		input: { event: "Testarrangement", step: "food" },
	};
	const getSteps = (t: TestBackend) =>
		t.run(async (ctx) => (await ctx.db.query("events").first())?.completedChecklistSteps);

	it("only suggests, and knows afterwards whether it was confirmed", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		const { getToolResults } = stubFakeModel(
			[{ name: "find_actions", args: {} }],
			[{ name: "propose_action", args: request }],
			"Jeg foreslår å krysse av for maten.",
		);
		const { conversationId, answer } = await intern.action(ask, buildQuestion("Maten er bestilt"));
		expect(getToolResults()[0]).toContain("events.setChecklistStep");
		expect(getToolResults()[1]).toContain("ikke lagret ennå");
		expect(await getSteps(t)).toBeNull();

		const [proposalId] = answer.proposals ?? [];
		if (!proposalId) throw new Error("No proposal");
		const { sent } = stubFakeModel("Ja.");
		await intern.mutation(api.assistant.proposals.confirm, { proposalId });
		expect(await getSteps(t)).toEqual(["food"]);
		await intern.action(ask, { ...buildQuestion("Er det gjort?"), conversationId });
		expect(sent.at(-1)?.messages.at(-1)?.content).toContain("bekreftet av brukeren og lagret");
	});

	it("closes the card when the person writes instead of confirming", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		stubFakeModel([{ name: "propose_action", args: request }], "");
		const { conversationId, answer } = await intern.action(ask, buildQuestion("Maten er bestilt"));
		expect(answer.text).toBe("");
		const [proposalId] = answer.proposals ?? [];
		if (!proposalId) throw new Error("No proposal");

		const { sent } = stubFakeModel([{ name: "propose_action", args: request }], "");
		const secondReply = await intern.action(ask, { ...buildQuestion("ja"), conversationId });
		const messages = sent[0]?.messages ?? [];
		expect(messages.at(-1)?.content).toContain("i stedet for å bekrefte");
		expect(messages.every(({ content }) => content !== "")).toBe(true);
		expect(secondReply.answer.proposals).toHaveLength(1);

		await intern.mutation(api.assistant.proposals.confirm, { proposalId });
		expect(await intern.query(api.assistant.proposals.get, { proposalId })).toMatchObject({
			status: "superseded",
		});
		expect(await getSteps(t)).toBeNull();
	});

	it("tells the model what is wrong, and stops after five", async () => {
		const { t, companyId, intern } = await setupIntern();
		await insertEvent(t, companyId);
		const { getToolResults } = stubFakeModel(
			[
				{ name: "propose_action", args: { ...request, input: { event: "Ukjent", step: "food" } } },
				...["company-contact", "room", "format", "helpers", "food", "practical"].map((step) => ({
					name: "propose_action",
					args: { ...request, input: { event: "Testarrangement", step } },
				})),
			],
			"Klart.",
		);
		const { answer } = await intern.action(ask, buildQuestion("Kryss av"));
		expect(getToolResults()[0]).toContain("Fant ikke arrangementet");
		expect(getToolResults().at(-1)).toContain("ikke lage flere");
		expect(answer.proposals).toHaveLength(5);
		expect(answer.toolCalls?.map(({ detail, outcome }) => outcome ?? detail)).toEqual([
			"failed",
			...Array.from({ length: 5 }, () => "Testarrangement"),
			"failed",
		]);
	});

	it("shows the board meetings only to the board", async () => {
		const { t, user, intern } = await setupIntern();
		await t.run((ctx) =>
			ctx.db.insert("boardMeetings", { date: "2027-01-12", time: "07:30", room: "Awk" }),
		);
		const { getToolResults } = stubFakeModel([{ name: "get_board_meetings", args: {} }], "Svar.");
		await intern.action(ask, buildQuestion("Når er neste styremøte?"));
		expect(getToolResults()[0]).toContain("Bare styret");
		expect(getToolResults()[0]).not.toContain("Awk");

		await insertInternal(t, user._id, "Leder");
		const board = stubFakeModel([{ name: "get_board_meetings", args: {} }], "Svar.");
		await intern.action(ask, buildQuestion("Når er neste styremøte?"));
		expect(board.getToolResults()[0]).toContain("2027-01-12");
		expect(board.getToolResults()[0]).toContain('"room":"Awk"');
	});
});
