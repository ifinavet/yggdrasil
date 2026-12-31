import { ASSISTANT_NAME } from "@workspace/shared/constants";
import { LEADER } from "@workspace/shared/organization/position";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertDocument } from "../../../test/assistant";
import { CHANNEL, INTERN, setupSlack } from "../../../test/assistantSlack";
import {
	insertEvent,
	insertFoodItem,
	insertInternal,
	insertMember,
	insertRegistration,
	insertStudent,
	insertUser,
	requireValue,
	skipDelays,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { buildProposalMessage } from "./messages";

const NO_ACCESS = "Jeg finner ingen med tilgang til Bifrost på e-posten du har i Slack.";
const EVENT = "Bedpres med Eksempel AS";

const proposeSeats = (seats: number) => [
	{
		name: "propose_action",
		args: { action: "events.update", input: { event: EVENT, seats } },
	},
];

const listConversations = ({ t }: Awaited<ReturnType<typeof setupSlack>>) =>
	t.run((ctx) => ctx.db.query("assistantConversations").collect());
const listThreads = ({ t }: Awaited<ReturnType<typeof setupSlack>>) =>
	t.run((ctx) => ctx.db.query("assistantSlackThreads").collect());

async function setupProposal(...turns: Parameters<typeof setupSlack>) {
	const slack = await setupSlack(proposeSeats(60), "", ...turns);
	const eventId = await insertEvent(slack.t, slack.companyId, {
		title: EVENT,
		eventStart: Date.now() + 10 * DAY_MS,
		participationLimit: 40,
		foodItem: await insertFoodItem(slack.t),
	});
	await slack.ask({ text: "<@UBOT> endre til 60 plasser" });
	const card = requireValue(slack.getMessages()[0]);
	const getSeats = async () =>
		(await slack.t.run((ctx) => ctx.db.get(eventId)))?.participationLimit;
	return { ...slack, card, eventId, getSeats };
}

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

describe("Slack questions", () => {
	it.each([
		["mention", { text: "<@UBOT> Hva koster en bedpres?" }, "100.000001"],
		["mention in a thread", { text: "<@UBOT> Hva?", thread_ts: "90.000001" }, "90.000001"],
		["direct message", { type: "message", channel_type: "im", text: "Hva?" }, "100.000001"],
	])("answers a %s in the thread", async (_name, event, threadTs) => {
		const slack = await setupSlack(
			[{ name: "search_documents", args: { queries: ["bedpres"] } }],
			"30 000 kr [1].",
		);
		await insertDocument(slack.t, "Priser", "En bedpres koster 30 000 kr.");
		expect((await slack.ask(event)).status).toBe(200);
		const [answer, ...others] = slack.getMessages();
		expect(others).toEqual([]);
		expect(answer?.thread_ts).toBe(threadTs);
		expect(answer?.blocks).toEqual([
			{
				type: "markdown",
				text: "30 000 kr [¹](https://docs.google.com/document/d/Priser/edit).",
			},
			{
				type: "context",
				elements: [
					{
						type: "mrkdwn",
						text: "1. <https://docs.google.com/document/d/Priser/edit|Priser>",
					},
				],
			},
		]);
	});

	it.each([
		["channel message without a mention", { type: "message", channel_type: "channel" }],
		["thread reply without a mention", { type: "message", channel_type: "group", thread_ts: "1" }],
		["bot message", { type: "message", channel_type: "im", bot_id: "B1" }],
		["mention from a bot", { bot_id: "B1" }],
		["edited message", { type: "message", channel_type: "im", subtype: "message_changed" }],
	])("ignores a %s", async (_name, event) => {
		const slack = await setupSlack("Aldri brukt");
		expect((await slack.ask({ text: "Hva mener du?", ...event })).status).toBe(200);
		expect(slack.directory.calls).toEqual([]);
		expect(await listThreads(slack)).toEqual([]);
	});

	it("acknowledges before the answer is made", async () => {
		const slack = await setupSlack("Hei.");
		const response = await slack.send("events", slack.buildEvent({ text: "<@UBOT> Hei" }));
		expect(response.status).toBe(200);
		expect(slack.model.sent).toEqual([]);
		await slack.finish();
		expect(slack.getMessages()).toHaveLength(1);
	});

	it("answers a repeated delivery once", async () => {
		const slack = await setupSlack("Hei.");
		await slack.ask({ text: "<@UBOT> Hei" });
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages()).toHaveLength(1);
	});

	it("shares the conversation with Bifrost", async () => {
		const slack = await setupSlack("Første svar.", "Andre svar.", "Tredje svar.");
		await slack.ask({ text: "<@UBOT> Første?" });
		await slack.ask({ text: "<@UBOT> Andre?", ts: "101.000001", thread_ts: "100.000001" });
		const [conversation, ...others] = await slack.intern.query(
			api.assistant.conversations.list,
			{},
		);
		expect(others).toEqual([]);
		expect(conversation?.title).toBe("Første?");
		await slack.intern.action(api.assistant.chat.ask, {
			conversationId: requireValue(conversation)._id,
			question: "Tredje?",
			questionId: "web",
		});
		await slack.ask({ text: "<@UBOT> Fjerde?", ts: "102.000001", thread_ts: "100.000001" });
		const sent = slack.model.sent.at(-1)?.messages.map(({ content }) => content);
		expect(sent).toEqual(expect.arrayContaining(["Første?", "Andre?", "Tredje?", "Fjerde?"]));
	});

	it("starts a new conversation after the first is deleted in Bifrost", async () => {
		const slack = await setupSlack("Svar.");
		await slack.ask({ text: "<@UBOT> Første?" });
		await slack.intern.mutation(api.assistant.conversations.removeAll, {});
		expect(await listThreads(slack)).toEqual([]);
		await slack.ask({ text: "<@UBOT> Andre?", ts: "101.000001", thread_ts: "100.000001" });
		expect(slack.getMessages().at(-1)?.text).toBe("Svar.");
		expect((await listConversations(slack)).map(({ title }) => title)).toEqual(["Andre?"]);
	});

	it("keeps two people in one thread in separate conversations", async () => {
		const slack = await setupSlack("Svar.");
		const colleague = await insertMember(slack.t, "internal", "ola@ifinavet.no");
		slack.directory.slackUsers.push({ id: "U2", email: "ola@ifinavet.no", name: "Ola Lie" });
		await slack.ask({ text: "<@UBOT> Mitt?" });
		await slack.ask({ user: "U2", text: "<@UBOT> Ditt?", ts: "101.0", thread_ts: "100.000001" });
		const conversations = await listConversations(slack);
		expect(conversations.map(({ userId }) => userId)).toEqual([slack.user._id, colleague._id]);
	});

	it("describes the person in Slack to the model", async () => {
		const slack = await setupSlack("Svar.");
		const colleague = await insertMember(slack.t, "internal", "ola@ifinavet.no", {
			firstName: "Ola",
			lastName: "Lie",
		});
		await insertInternal(slack.t, colleague._id, "Kasserer");
		slack.directory.slackUsers.push({ id: "U2", email: "ola@ifinavet.no", name: "Slack-Ola" });
		await slack.ask({ text: "<@UBOT> Hva heter jeg?" });
		await slack.ask({ user: "U2", text: "<@UBOT> Og jeg?", ts: "101.0", thread_ts: "100.000001" });
		const [intern, treasurer, ...others] = slack.model.sent.map((request) =>
			JSON.stringify(request),
		);
		expect(others).toEqual([]);
		expect(intern).toContain("Test Testesen");
		expect(intern).not.toMatch(/Ola|Kasserer/);
		expect(treasurer).toMatch(/Ola Lie.*Kasserer/);
		expect(treasurer).not.toMatch(/Test Testesen|Slack-Ola/);
	});

	it("asks the person to wait while an answer is being made", async () => {
		const slack = await setupSlack("Svar.");
		await slack.send("events", slack.buildEvent({ text: "<@UBOT> Første?" }));
		await slack.ask({ text: "<@UBOT> Andre?", ts: "101.000001", thread_ts: "100.000001" });
		expect(slack.getMessages().map(({ text }) => text)).toEqual(
			expect.arrayContaining(["Svar.", expect.stringContaining("Jeg svarer fortsatt")]),
		);
		expect(slack.model.sent).toHaveLength(1);
	});

	it("reports a failed answer and accepts the next question", async () => {
		const slack = await setupSlack(503, 503, 503, "Svar.");
		await skipDelays(slack.ask({ text: "<@UBOT> Første?" }));
		expect(slack.getMessages().at(-1)?.text).toContain("svarer ikke akkurat nå");
		await slack.ask({ text: "<@UBOT> Andre?", ts: "101.000001", thread_ts: "100.000001" });
		expect(slack.getMessages().at(-1)?.text).toBe("Svar.");
	});

	it("lost connection to the backend", async () => {
		const slack = await setupSlack("Svar.");
		const send = fetch;
		let isLost = false;
		vi.stubGlobal("fetch", async (...request: Parameters<typeof fetch>) => {
			const isAction = String(request[0]).endsWith("/api/action");
			if (!isAction || isLost) return await send(...request);
			isLost = true;
			await send(...request);
			throw new TypeError("fetch failed");
		});
		await skipDelays(slack.ask({ text: "<@UBOT> Hei" }));
		expect(slack.getMessages().map(({ text }) => text)).toEqual(["Svar."]);
		expect(slack.model.sent).toHaveLength(1);
		expect(await slack.t.run((ctx) => ctx.db.query("assistantTurns").collect())).toHaveLength(1);
	});

	it("answers when Slack refuses the status", async () => {
		const slack = await setupSlack("Svar.");
		const handle = slack.directory.handle;
		vi.spyOn(slack.directory, "handle").mockImplementation((request) =>
			request.url.pathname.endsWith("setStatus")
				? Response.json({ ok: false, error: "missing_scope" })
				: handle(request),
		);
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages().at(-1)?.text).toBe("Svar.");
	});

	it("reads mentions, links and entities as text", async () => {
		const slack = await setupSlack("Svar.");
		slack.directory.slackUsers.push({ id: "U2", email: "ola@ifinavet.no", name: "Ola Lie" });
		await slack.ask({
			text: "<@UBOT> Er <@U2> i <#C2|styret> &amp; på <https://ifinavet.no|ifinavet.no> &lt;3",
		});
		expect(slack.model.sent[0]?.messages.at(-1)?.content).toBe(
			"Er Ola Lie i #styret & på ifinavet.no (https://ifinavet.no) <3",
		);
	});

	it("does not answer in a channel shared with others", async () => {
		const slack = await setupSlack("Aldri brukt");
		await slack.ask({ text: "<@UBOT> Hei" }, { is_ext_shared_channel: true });
		expect(slack.getMessages().map(({ text }) => text)).toEqual([
			"Jeg svarer ikke i kanaler som er delt med andre enn Navet.",
		]);
		expect(slack.model.sent).toEqual([]);
	});
});

describe("Slack thread context", () => {
	const THREAD_TS = "1798538000.000001";
	const LATER_TS = "1798549000.000001";
	const followUp = { text: "<@UBOT> hva mente hun?", ts: LATER_TS, thread_ts: THREAD_TS };
	const listContents = ({ model }: Awaited<ReturnType<typeof setupSlack>>) =>
		(model.sent.at(-1)?.messages ?? [])
			.filter(({ role }) => role === "user")
			.map(({ content }) => content ?? "");
	const getThreadText = (slack: Awaited<ReturnType<typeof setupSlack>>) => {
		const [threadText = "", question, ...others] = listContents(slack);
		expect(question).toBe("hva mente hun?");
		expect(others).toEqual([]);
		return threadText;
	};

	async function setupThread(...replies: string[]) {
		const slack = await setupSlack("Svar.");
		slack.directory.slackUsers.push(
			{ id: "U2", email: "ola@ifinavet.no", name: "Ola Lie" },
			{ id: "U3", email: "", name: "Instinct", bot: true },
		);
		slack.insertMessage({ ts: THREAD_TS, user: "U2", text: "Kan <@U1> booke Simula?" });
		for (const [index, text] of replies.entries())
			slack.insertMessage({
				ts: `${1798538001 + index}.000001`,
				thread_ts: THREAD_TS,
				user: "U3",
				text,
			});
		return slack;
	}

	it("gives the model what others and the bot wrote", async () => {
		const slack = await setupThread("Rommet er opptatt &amp; stengt.");
		await slack.ask({
			user: "U2",
			text: "<@UBOT> er det sant?",
			ts: "1798538100.0",
			thread_ts: THREAD_TS,
		});
		slack.insertMessage({
			ts: "1798999999.000001",
			thread_ts: THREAD_TS,
			user: "U2",
			text: "Senere",
		});
		slack.insertMessage({ ts: "1798538050.000001", user: "U2", text: "Utenfor" });
		await slack.ask(followUp);
		expect(getThreadText(slack).split("\n").slice(1)).toEqual([
			'{"author":"Ola Lie","text":"Kan Kari Moe booke Simula?"}',
			'{"author":"Instinct","text":"Rommet er opptatt & stengt."}',
			`{"author":"${ASSISTANT_NAME}","text":"${NO_ACCESS}"}`,
		]);
	});

	it("saves only the question", async () => {
		const slack = await setupThread("Hemmelig");
		await slack.ask(followUp);
		const turns = await slack.t.run((ctx) => ctx.db.query("assistantTurns").collect());
		expect(turns.map(({ question }) => question)).toEqual(["hva mente hun?"]);
	});

	it("keeps answers from a thread out of the reports", async () => {
		const slack = await setupThread("Bare for styret");
		await slack.ask(followUp);
		const [turn] = await slack.t.run((ctx) => ctx.db.query("assistantTurns").collect());
		const turnId = requireValue(turn)._id;
		await expect(slack.intern.mutation(api.assistant.reports.submit, { turnId })).rejects.toThrow(
			"en Slack-tråd",
		);
	});

	it("keeps the first and the newest messages of a long thread", async () => {
		const slack = await setupThread(...Array.from({ length: 450 }, (_, index) => `Nr ${index}.`));
		await slack.ask(followUp);
		expect(slack.getCalls("conversations.replies")).toHaveLength(3);
		expect(getThreadText(slack)).toContain("booke Simula");
		expect(getThreadText(slack)).toContain("Nr 449.");
		expect(getThreadText(slack)).not.toContain("Nr 399.");
	});

	it("limits the length of the thread", async () => {
		const slack = await setupThread("a".repeat(40_000), "Nyeste");
		await slack.ask(followUp);
		expect(getThreadText(slack).length).toBeLessThan(16_000);
		expect(getThreadText(slack)).toContain("booke Simula");
		expect(getThreadText(slack)).toContain("Nyeste");
	});

	it.each([
		["national ID", "Fnr:\n01017012345", "01017012345"],
		["account number", "Konto\n1234.56.78903", "1234.56.78903"],
		["password", "Passord: hemmelig1", "hemmelig1"],
		["door code", "Dørkoden er 4821", "4821"],
		["national ID at the cut", `01017012345 ${"a".repeat(11_988)}`, "17012345"],
	])("removes a %s", async (_name, text, secret) => {
		const slack = await setupThread(text);
		await slack.ask(followUp);
		expect(getThreadText(slack)).toContain('"author":"Ola Lie"');
		expect(getThreadText(slack)).not.toContain(secret);
	});

	it("names authors without a Slack profile", async () => {
		const slack = await setupThread();
		slack.insertMessage({
			ts: "1798538010.0",
			thread_ts: THREAD_TS,
			username: "GitHub",
			text: "A",
		});
		slack.insertMessage({ ts: "1798538020.0", thread_ts: THREAD_TS, user: "UGONE", text: "B" });
		await slack.ask(followUp);
		expect(getThreadText(slack)).toContain('{"author":"GitHub","text":"A"}');
		expect(getThreadText(slack)).toContain('{"author":"Ukjent","text":"B"}');
	});

	it("answers without the thread when Slack refuses to show it", async () => {
		const slack = await setupThread("Hei");
		const handle = slack.directory.handle;
		vi.spyOn(slack.directory, "handle").mockImplementation((request) =>
			request.url.pathname.endsWith("conversations.replies")
				? Response.json({ ok: false, error: "missing_scope" })
				: handle(request),
		);
		await slack.ask(followUp);
		expect(slack.getMessages().at(-1)?.text).toBe("Svar.");
		expect(listContents(slack)).toEqual(["hva mente hun?"]);
	});

	it("reads nothing for a question outside a thread", async () => {
		const slack = await setupThread();
		await slack.ask({ text: "<@UBOT> Hei", ts: LATER_TS });
		expect(slack.getCalls("conversations.replies")).toEqual([]);
	});
});

describe("Slack access", () => {
	it.each([
		["unknown email", { email: "ukjent@ifinavet.no" }, {}],
		["missing email", { email: "" }, {}],
		["guest", { guest: true }, {}],
		["person from another workspace", { teamId: "TOTHER" }, {}],
		["deactivated member", { deleted: true }, {}],
		["unconfirmed email", { isEmailConfirmed: false }, {}],
		["locked user", {}, { locked: true }],
	])("refuses a %s", async (_name, slackUser, user) => {
		const slack = await setupSlack("Aldri brukt");
		await slack.t.run((ctx) => ctx.db.patch(slack.user._id, user));
		slack.directory.slackUsers.splice(0, 1, { ...INTERN, ...slackUser });
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages().map(({ text }) => text)).toEqual([NO_ACCESS]);
		expect(slack.model.sent).toEqual([]);
	});

	it("refuses a locked account with a second open user", async () => {
		const slack = await setupSlack("Aldri brukt");
		await insertMember(slack.t, "internal", "kari@uio.no");
		await slack.t.run(async (ctx) => {
			await ctx.db.patch(slack.user._id, { locked: true });
			await ctx.db.insert("memberAccounts", {
				workspaceEmail: "intern@ifinavet.no",
				uioEmail: "kari@uio.no",
				userId: slack.user._id,
				stage: "active",
				google: "existing",
				updatedAt: 0,
			});
		});
		slack.directory.slackUsers.splice(0, 1, { ...INTERN, email: "kari@uio.no" });
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages().map(({ text }) => text)).toEqual([NO_ACCESS]);
	});

	it("refuses a student without a role", async () => {
		const slack = await setupSlack("Aldri brukt");
		await insertUser(slack.t, "student@uio.no");
		slack.directory.slackUsers.splice(0, 1, { ...INTERN, email: "student@uio.no" });
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages().map(({ text }) => text)).toEqual([NO_ACCESS]);
	});

	it.each([
		["active", "Svar."],
		["offboarded", NO_ACCESS],
	] as const)("checks the UiO address of an %s account", async (stage, text) => {
		const slack = await setupSlack("Svar.");
		await slack.t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				workspaceEmail: "intern@ifinavet.no",
				uioEmail: "kari@uio.no",
				userId: slack.user._id,
				stage,
				google: "existing",
				updatedAt: 0,
			}),
		);
		slack.directory.slackUsers.splice(0, 1, { ...INTERN, email: "Kari@UiO.no" });
		await slack.ask({ text: "<@UBOT> Hei" });
		expect(slack.getMessages().at(-1)?.text).toBe(text);
	});

	it.each([
		["wrong signature", { "x-slack-signature": `v0=${"0".repeat(64)}` }],
		["malformed signature", { "x-slack-signature": "v0=abc" }],
		["old timestamp", { "x-slack-request-timestamp": "1" }],
		["invalid timestamp", { "x-slack-request-timestamp": "nå" }],
	])("refuses a request with a %s", async (_name, headers) => {
		const slack = await setupSlack("Aldri brukt");
		for (const path of ["events", "buttons"])
			expect((await slack.send(path, slack.buildEvent({}), headers)).status).toBe(401);
		await slack.finish();
		expect(slack.directory.calls).toEqual([]);
	});

	it("refuses every request without a signing secret", async () => {
		const slack = await setupSlack("Aldri brukt");
		vi.stubEnv("SLACK_SIGNING_SECRET", "");
		expect((await slack.send("events", slack.buildEvent({}))).status).toBe(401);
	});

	it("confirms the address for Slack", async () => {
		const slack = await setupSlack();
		const body = JSON.stringify({ type: "url_verification", challenge: "abc" });
		expect(await (await slack.send("events", body)).json()).toEqual({ challenge: "abc" });
	});

	it("publishes only the public key", async () => {
		const { t } = await setupSlack();
		const { keys } = await (await t.fetch("/assistant/slack/jwks.json", { method: "GET" })).json();
		expect(Object.keys(keys[0]).sort()).toEqual(["alg", "crv", "kid", "kty", "use", "x", "y"]);
		vi.stubEnv("ASSISTANT_SLACK_KEY", "");
		const response = await t.fetch("/assistant/slack/jwks.json", { method: "GET" });
		expect(response.status).toBe(404);
	});
});

describe("files in Slack", () => {
	const URL_PREFIX = "https://files.slack.com/files-pri/T1-F1/download/";
	const shared = { type: "message", channel_type: "im", subtype: "file_share" };

	async function setupFiles(
		respond: (url: URL, init?: RequestInit) => Response,
		isBackendDown = false,
	) {
		const slack = await setupSlack("Bekk.");
		const answerOthers = globalThis.fetch;
		const downloads: { url: string; authorization: string | null }[] = [];
		vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (isBackendDown && url.pathname === "/api/action") throw new Error("Connection lost");
			if (!url.hostname.startsWith("files.")) return answerOthers(input, init);
			downloads.push({
				url: url.href,
				authorization: new Headers(init?.headers).get("Authorization"),
			});
			return respond(url, init);
		});
		const listBlobs = () => slack.t.run((ctx) => ctx.db.system.query("_storage").collect());
		const { length: seededCount } = await listBlobs();
		const countFiles = async () => (await listBlobs()).length - seededCount;
		return { ...slack, downloads, countFiles };
	}

	const readQuestions = ({ model }: Awaited<ReturnType<typeof setupSlack>>) =>
		JSON.stringify(model.sent[0]?.messages.at(-1)?.content);

	it("are read with the question", async () => {
		const slack = await setupFiles(() => new Response("Bekk;3. mars"));
		await slack.ask({
			...shared,
			text: "Hvem kommer?",
			files: [{ name: "liste.csv", size: 12, url_private_download: `${URL_PREFIX}liste.csv` }],
		});
		expect(readQuestions(slack)).toContain("Bekk | 3. mars");
		expect(readQuestions(slack)).toContain("Hvem kommer?");
		expect(slack.downloads).toEqual([
			{ url: `${URL_PREFIX}liste.csv`, authorization: expect.stringMatching(/^Bearer xoxb/) },
		]);
		expect(slack.getMessages()[0]?.blocks).toMatchObject([{ text: "Bekk." }]);
	});

	it("can be sent without a question, and large images in a smaller size", async () => {
		const slack = await setupFiles(() => new Response(new Uint8Array([0xff, 0xd8, 0xff])));
		await slack.ask({
			...shared,
			text: "",
			files: [
				{
					name: "bilde.jpg",
					size: 8_000_000,
					url_private_download: `${URL_PREFIX}bilde.jpg`,
					thumb_1024: `${URL_PREFIX}bilde_1024.jpg`,
				},
			],
		});
		expect(slack.downloads.map(({ url }) => url)).toEqual([`${URL_PREFIX}bilde_1024.jpg`]);
		expect(readQuestions(slack)).toContain("data:image/jpeg;base64,/9j/");
	});

	it.each([
		["the bot may not read files", "text/html", `${URL_PREFIX}liste.csv`, 1],
		["the file is somewhere else", "text/csv", "https://files.example.com/liste.csv", 0],
	])("say so when %s, and leak no token", async (_, type, url, downloadCount) => {
		const slack = await setupFiles(
			() => new Response("<html>Logg inn</html>", { headers: { "Content-Type": type } }),
		);
		await slack.ask({
			...shared,
			text: "Hvem kommer?",
			files: [{ name: "liste.csv", size: 12, url_private_download: url }],
		});
		expect(slack.model.sent).toEqual([]);
		expect(slack.downloads).toHaveLength(downloadCount);
		expect(JSON.stringify(slack.getMessages())).toContain("fikk ikke lest filen");
	});

	it("stop loading a file that is too large, and leave nothing behind", async () => {
		const chunk = new Uint8Array(1_000_000);
		let loadedChunks = 0;
		const slack = await setupFiles(
			() =>
				new Response(
					new ReadableStream({
						pull(controller) {
							loadedChunks++;
							controller.enqueue(chunk);
							if (loadedChunks === 50) controller.close();
						},
					}),
				),
		);
		await slack.ask({
			...shared,
			text: "Hva er dette?",
			files: [{ name: "stor.pdf", url_private_download: `${URL_PREFIX}stor.pdf` }],
		});
		expect(loadedChunks).toBeLessThan(15);
		expect(JSON.stringify(slack.getMessages())).toContain("høyst 10 MB");
		expect(await slack.countFiles()).toBe(0);
	});

	it("leave nothing behind when the reading never starts", async () => {
		const slack = await setupFiles(() => new Response("Bekk;3. mars"), true);
		await slack.ask({
			...shared,
			text: "Hva er dette?",
			files: [{ name: "a.csv", url_private_download: `${URL_PREFIX}a.csv` }],
		});
		expect(slack.downloads).toHaveLength(1);
		expect(await slack.countFiles()).toBe(0);
	});

	it("refuse a type the assistant cannot read", async () => {
		const slack = await setupFiles(() => new Response("PK"));
		await slack.ask({
			...shared,
			text: "Hva er dette?",
			files: [{ name: "a.zip", size: 2, url_private_download: `${URL_PREFIX}a.zip` }],
		});
		expect(slack.model.sent).toEqual([]);
		expect(JSON.stringify(slack.getMessages())).toContain("a.zip: Filen må være PDF");
	});
});

describe("Slack proposal cards", () => {
	it("shows the change with buttons and saves it once confirmed", async () => {
		const slack = await setupProposal();
		expect(JSON.stringify(slack.card.blocks)).toContain("*Plasser:* 40 plasser → 60 plasser");
		expect(await slack.getSeats()).toBe(40);
		await slack.click("confirm", slack.card);
		expect(await slack.getSeats()).toBe(60);
		const [card] = slack.getMessages();
		expect(JSON.stringify(card?.blocks)).toContain("✅ Utført");
		expect(JSON.stringify(card?.blocks)).toContain(`/events/${slack.eventId}|Åpne i Bifrost`);
		expect(JSON.stringify(card?.blocks)).not.toContain("button");
	});

	it("cancels without saving", async () => {
		const slack = await setupProposal();
		await slack.click("cancel", slack.card);
		expect(await slack.getSeats()).toBe(40);
		expect(JSON.stringify(slack.getMessages()[0]?.blocks)).toContain("Avbrutt");
	});

	it("refuses a click from someone else", async () => {
		const slack = await setupProposal();
		await insertMember(slack.t, "super-admin", "ola@ifinavet.no");
		slack.directory.slackUsers.push({ id: "U2", email: "ola@ifinavet.no", name: "Ola Lie" });
		await slack.click("confirm", slack.card, "U2");
		expect(await slack.getSeats()).toBe(40);
		expect(slack.getCalls("chat.update")).toEqual([]);
		expect(slack.getCalls("chat.postEphemeral")[0]?.body).toMatchObject({
			channel: CHANNEL,
			user: "U2",
			text: "Forslaget er slettet eller hører til noen andre.",
		});
	});

	it("refuses a click after the role is removed", async () => {
		const slack = await setupProposal();
		await slack.t.run(async (ctx) => {
			for (const { _id } of await ctx.db.query("accessRights").collect()) await ctx.db.delete(_id);
		});
		await slack.click("confirm", slack.card);
		expect(await slack.getSeats()).toBe(40);
		expect(slack.getCalls("chat.postEphemeral")[0]?.body).toMatchObject({ text: NO_ACCESS });
	});

	it("shows the new values when the event has changed", async () => {
		const slack = await setupProposal();
		await slack.t.run((ctx) => ctx.db.patch(slack.eventId, { participationLimit: 50 }));
		await slack.click("confirm", slack.card);
		const [card] = slack.getMessages();
		expect(JSON.stringify(card?.blocks)).toContain("Noe er endret");
		expect(JSON.stringify(card?.blocks)).toContain("50 plasser → 60 plasser");
		expect(await slack.getSeats()).toBe(50);
		await slack.click("confirm", requireValue(card));
		expect(await slack.getSeats()).toBe(60);
	});

	it("saves nothing when an outdated card is clicked twice", async () => {
		const slack = await setupProposal();
		await slack.t.run((ctx) => ctx.db.patch(slack.eventId, { participationLimit: 50 }));
		const card = structuredClone(slack.card);
		await slack.click("confirm", card);
		await slack.click("confirm", card);
		expect(await slack.getSeats()).toBe(50);
		expect(JSON.stringify(slack.getMessages()[0]?.blocks)).toContain("50 plasser → 60 plasser");
	});

	it("posts a new card when the earlier one is deleted in Slack", async () => {
		const slack = await setupProposal(proposeSeats(70), "");
		const handle = slack.directory.handle;
		vi.spyOn(slack.directory, "handle").mockImplementation((request) =>
			request.url.pathname.endsWith("chat.update")
				? Response.json({ ok: false, error: "message_not_found" })
				: handle(request),
		);
		await slack.ask({ text: "<@UBOT> nei, 70", ts: "101.000001", thread_ts: "100.000001" });
		expect(JSON.stringify(slack.getMessages().at(-1)?.blocks)).toContain("70 plasser");
		expect((await listThreads(slack))[0]?.cards).toHaveLength(1);
	});

	it("shows why a change was refused and keeps the buttons", async () => {
		const slack = await setupProposal();
		await slack.t.run((ctx) => ctx.db.patch(slack.eventId, { eventStart: Date.now() - DAY_MS }));
		await slack.click("confirm", slack.card);
		const blocks = JSON.stringify(slack.getMessages()[0]?.blocks);
		expect(blocks).toContain("Arrangementet har startet");
		expect(blocks).toContain("Bekreft");
	});

	it("closes the card when the person writes something new", async () => {
		const slack = await setupProposal(proposeSeats(70), "");
		await slack.ask({ text: "<@UBOT> nei, 70", ts: "101.000001", thread_ts: "100.000001" });
		const [earlier, later] = slack.getMessages();
		expect(JSON.stringify(earlier?.blocks)).toContain("Avbrutt");
		expect(JSON.stringify(later?.blocks)).toContain("70 plasser");
	});

	it.each([
		["channel", CHANNEL, 0],
		["direct message", "D1", 1],
	])("shows a student's name in a %s only when it is private", async (_, channel, cards) => {
		const slack = await setupSlack(
			[
				{
					name: "propose_action",
					args: {
						action: "attendance.setAttendance",
						input: { event: EVENT, student: "Per Prøvesen", status: "confirmed" },
					},
				},
			],
			"Skriv til meg direkte.",
		);
		const internalChannel = requireValue(slack.directory.slackChannels.get(CHANNEL));
		slack.directory.slackChannels.set("D1", { ...internalChannel, id: "D1", messages: [] });
		const eventId = await insertEvent(slack.t, slack.companyId, {
			title: EVENT,
			eventStart: Date.now() - DAY_MS / 24,
		});
		const student = await insertUser(slack.t, "per@uio.example", {
			firstName: "Per",
			lastName: "Prøvesen",
		});
		await insertStudent(slack.t, student._id);
		await insertRegistration(slack.t, eventId, student._id, "registered");
		await slack.ask(
			channel === CHANNEL
				? { text: "<@UBOT> Per møtte" }
				: { type: "message", channel_type: "im", channel, text: "Per møtte" },
		);
		const posts = slack
			.getCalls("chat.postMessage")
			.filter(({ body }) => JSON.stringify(body).includes("Prøvesen"));
		expect(posts).toHaveLength(cards);
	});

	it("stays within the number of blocks Slack accepts", () => {
		const { blocks = [] } = buildProposalMessage(
			{
				card: {
					title: "Ny side",
					changes: [{ label: "Innhold", to: "ord ".repeat(60_000) }],
					path: "/resources",
				},
				status: "open",
				isStraffepils: false,
			},
			"p1" as Id<"assistantProposals">,
		);
		expect(blocks.length).toBeLessThanOrEqual(50);
		expect(JSON.stringify(blocks)).toContain("for lang for Slack");
		expect(JSON.stringify(blocks)).toContain("Bekreft");
	});

	it("gives and undoes a straffepils", async () => {
		const slack = await setupSlack(
			[
				{
					name: "propose_action",
					args: { action: "boardMeetings.giveStraffepils", input: { person: "Ola Lie" } },
				},
			],
			"",
		);
		await insertInternal(slack.t, slack.user._id, LEADER);
		const colleague = await insertUser(slack.t, "ola@ifinavet.no", {
			firstName: "Ola",
			lastName: "Lie",
		});
		await insertInternal(slack.t, colleague._id, "Intern");
		await slack.t.run((ctx) =>
			ctx.db.insert("boardMeetings", { date: "2027-01-12", time: "07:30", room: "Awk" }),
		);
		const countStraffepils = async () =>
			(await slack.t.run((ctx) => ctx.db.query("straffepils").collect())).length;
		await slack.ask({ text: "<@UBOT> gi Ola en straffepils" });
		const [card] = slack.getMessages();
		expect(JSON.stringify(card?.blocks)).toContain("Gi straffepils?");
		await slack.click("confirm", requireValue(card));
		expect(await countStraffepils()).toBe(1);
		const [postedMessage] = slack.getMessages();
		await slack.click("undo", requireValue(postedMessage));
		expect(await countStraffepils()).toBe(0);
	});
});

describe("Slack charts", () => {
	const chart = {
		kind: "bar",
		title: "Plasser",
		series: ["Plasser"],
		points: [
			{ label: "Kurs", values: [40] },
			{ label: "Bedpres", values: [60] },
		],
	};
	const setupChart = () =>
		setupSlack([{ name: "show_chart", args: chart }], "Bedpres har flest plasser.");
	const question = { text: "<@UBOT> tegn kurs 40 og bedpres 60" };

	it("follows the answer in the thread", async () => {
		const slack = await setupChart();
		await slack.ask(question);
		const [answer, drawing, ...others] = slack.getMessages();
		expect(others).toEqual([]);
		expect(answer?.text).toBe("Bedpres har flest plasser.");
		expect(drawing).toMatchObject({
			thread_ts: "100.000001",
			text: "Plasser\nKurs: 40\nBedpres: 60",
			blocks: [{ type: "data_visualization", title: "Plasser" }],
		});
	});

	it.each([
		["Slack refuses the chart", () => Response.json({ ok: false, error: "invalid_blocks" })],
		["the connection breaks", () => Promise.reject(new TypeError("fetch failed"))],
	])("lists the figures when %s", async (_name, refuse) => {
		const slack = await setupChart();
		const send = fetch;
		vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) =>
			String(init?.body).includes("data_visualization") ? refuse() : await send(input, init),
		);
		await slack.ask(question);
		expect(slack.getMessages().map(({ text }) => text)).toEqual([
			"Bedpres har flest plasser.",
			"Plasser\nKurs: 40\nBedpres: 60",
		]);
	});
});

describe("Slack thread retention", () => {
	it("erases threads with their conversation and unanswered threads after a day", async () => {
		const slack = await setupSlack("Svar.", 503, 503, 503);
		await slack.ask({ text: "<@UBOT> Første?" });
		await skipDelays(slack.ask({ text: "<@UBOT> Andre?", ts: "200.000001" }));
		expect(await listThreads(slack)).toHaveLength(2);
		vi.setSystemTime(Date.now() + 2 * DAY_MS);
		await slack.t.mutation(internal.assistant.conversations.eraseExpired, {});
		expect((await listThreads(slack)).map(({ threadTs }) => threadTs)).toEqual(["100.000001"]);
		vi.setSystemTime(Date.now() + 31 * DAY_MS);
		await slack.t.mutation(internal.assistant.conversations.eraseExpired, {});
		expect(await listThreads(slack)).toEqual([]);
	});
});
