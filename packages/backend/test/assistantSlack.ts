import { makeFunctionReference } from "convex/server";
import { ConvexError, convexToJson, jsonToConvex, type Value } from "convex/values";
import { createLocalJWKSet, exportJWK, generateKeyPair, jwtVerify } from "jose";
import { vi } from "vitest";
import { setupIntern } from "./assistant";
import { createFakeDirectory, type FakeSlackUser } from "./fakeDirectory";
import { createFakeModel, type Turn } from "./fakeModel";
import type { TestBackend } from "./fixtures";
import { configureSlack } from "./iamFakes";

const SIGNING_SECRET = "signing-secret";
const SITE_URL = "https://test-placeholder.convex.site";
const signingKey = generateKeyPair("ES256", { extractable: true }).then(({ privateKey }) =>
	exportJWK(privateKey),
);

export const CHANNEL = "C1";
const BOT_ID = "UBOT";
export const INTERN: FakeSlackUser = { id: "U1", email: "intern@ifinavet.no", name: "Kari Moe" };

type Message = {
	ts: string;
	user?: string;
	username?: string;
	thread_ts?: string;
	text: string;
	blocks?: Record<string, unknown>[];
};

async function signBody(body: string, timestamp: number, secret: string) {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		key,
		encoder.encode(`v0:${timestamp}:${body}`),
	);
	return `v0=${Buffer.from(signature).toString("hex")}`;
}

async function callBackend(t: TestBackend, url: URL, init: RequestInit) {
	const keys = await (await t.fetch("/assistant/slack/jwks.json", { method: "GET" })).json();
	const token = new Headers(init.headers).get("authorization")?.replace("Bearer ", "") ?? "";
	const { payload } = await jwtVerify(token, createLocalJWKSet(keys), {
		issuer: `${SITE_URL}/assistant/slack`,
		audience: "assistant-slack",
	});
	const { path, args } = JSON.parse(String(init.body));
	const caller = t.withIdentity({ subject: payload.sub });
	const input = jsonToConvex(args[0]) as Record<string, Value>;
	const run = {
		"/api/query": () => caller.query(makeFunctionReference<"query">(path), input),
		"/api/mutation": () => caller.mutation(makeFunctionReference<"mutation">(path), input),
		"/api/action": () => caller.action(makeFunctionReference<"action">(path), input),
	}[url.pathname];
	try {
		return Response.json({ status: "success", value: convexToJson((await run?.()) ?? null) });
	} catch (error) {
		if (!(error instanceof ConvexError)) throw error;
		const errorData = convexToJson(error.data);
		return Response.json({ status: "error", errorMessage: "Refused", errorData });
	}
}

export async function setupSlack(...turns: Turn[]) {
	const { t, companyId, user, intern } = await setupIntern();
	const directory = createFakeDirectory();
	const model = createFakeModel(...turns);
	const messages: Message[] = [];
	const channel = {
		id: CHANNEL,
		name: "internt",
		is_private: false,
		is_archived: false,
		creator: "U0",
		purpose: { value: "" },
		members: [],
		messages,
	};
	directory.slackUsers.push(INTERN);
	directory.slackChannels.set(CHANNEL, channel);
	configureSlack();
	vi.stubEnv("SLACK_SIGNING_SECRET", SIGNING_SECRET);
	vi.stubEnv("ASSISTANT_SLACK_KEY", JSON.stringify(await signingKey));
	vi.stubEnv("CONVEX_SITE_URL", SITE_URL);
	vi.stubGlobal("fetch", async (input: string | URL | Request, init: RequestInit = {}) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (url.hostname === "slack.com")
			return directory.handle({ url, method: "POST", body: init.body as URLSearchParams });
		if (url.hostname === "test-placeholder.convex.cloud") return callBackend(t, url, init);
		if (url.hostname === "openrouter.ai") return model.answerRequest(init);
		throw new Error(`Unexpected fetch to ${url}`);
	});

	async function send(path: string, body: string, headers: Record<string, string> = {}) {
		const timestamp = Math.floor(Date.now() / 1000);
		return await t.fetch(`/assistant/slack/${path}`, {
			method: "POST",
			headers: {
				"x-slack-request-timestamp": String(timestamp),
				"x-slack-signature": await signBody(body, timestamp, SIGNING_SECRET),
				...headers,
			},
			body,
		});
	}

	const finish = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1));
	const buildEvent = (event: object, envelope: object = {}) =>
		JSON.stringify({
			type: "event_callback",
			...envelope,
			event: { type: "app_mention", channel: CHANNEL, user: INTERN.id, ts: "100.000001", ...event },
		});

	return {
		t,
		companyId,
		user,
		intern,
		directory,
		model,
		send,
		finish,
		buildEvent,
		async ask(event: object, envelope?: object) {
			const response = await send("events", buildEvent(event, envelope));
			await finish();
			return response;
		},
		async click(action_id: string, message: Message, slackUserId = INTERN.id) {
			const buttons = (message.blocks ?? []).flatMap(({ elements }) => elements ?? []) as {
				action_id: string;
				value: string;
			}[];
			const button = buttons.find((candidate) => candidate.action_id === action_id);
			if (!button) throw new Error(`No button ${action_id}`);
			const payload = {
				type: "block_actions",
				user: { id: slackUserId },
				channel: { id: CHANNEL },
				message: { ts: message.ts, thread_ts: message.thread_ts },
				actions: [button],
			};
			await send("buttons", new URLSearchParams({ payload: JSON.stringify(payload) }).toString());
			await finish();
		},
		insertMessage: (message: Message) => messages.unshift(message),
		getMessages: () => messages.filter(({ user }) => user === BOT_ID).reverse(),
		getCalls: (method: string) => directory.calls.filter((call) => call.method === method),
	};
}
