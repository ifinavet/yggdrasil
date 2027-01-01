import { vi } from "vitest";
import { removeRules } from "../convex/assistant/toolRules";

type Sent = {
	model: string;
	messages: {
		role: string;
		content?: string;
		tool_call_id?: string;
		reasoning_details?: unknown;
	}[];
	tools: { function: { name: string } }[];
	tool_choice: string;
	provider: object;
	cache_control?: object;
};

type WebPages = { found: { text?: string; citations?: object[] }[] };

export type Turn = string | { name: string; args: object }[] | number | object[] | WebPages;

const isToolCalls = (turn: object[]): turn is { name: string; args: object }[] =>
	turn.every((part) => "args" in part);

function buildStream(chunks: object[], end = "data: [DONE]\n\n") {
	const encoder = new TextEncoder();
	return new Response(
		new ReadableStream({
			start(controller) {
				controller.enqueue(encoder.encode(": OPENROUTER PROCESSING\n\n"));
				for (const chunk of chunks)
					controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
				controller.enqueue(encoder.encode(end));
				controller.close();
			},
		}),
	);
}

export const buildDelta = (fields: object, finish_reason: string | null = null) => ({
	choices: [{ index: 0, delta: fields, finish_reason }],
});

const splitHalves = (text: string) => [text.slice(0, text.length / 2), text.slice(text.length / 2)];

export function parseBody({ body }: RequestInit) {
	if (typeof body !== "string") throw new TypeError("Expected a JSON string as the request body");
	return JSON.parse(body);
}

export function createFakeModel(...turns: Turn[]) {
	const sent: Sent[] = [];
	function answerRequest(init: RequestInit) {
		sent.push(parseBody(init));
		const turn = turns[Math.min(sent.length, turns.length) - 1] ?? "";
		if (typeof turn === "number") return Response.json({ error: {} }, { status: turn });
		if (typeof turn === "string")
			return buildStream([
				...splitHalves(turn).map((content) => buildDelta({ role: "assistant", content })),
				buildDelta({}, "stop"),
			]);
		if ("found" in turn) return Response.json({ content: turn.found });
		if (!isToolCalls(turn)) return buildStream(turn, "");
		return buildStream([
			...["Først ", "søker jeg."].map((text) =>
				buildDelta({ reasoning_details: [{ type: "reasoning.text", index: 0, text }] }),
			),
			buildDelta({ reasoning_details: [{ type: "reasoning.text", index: 0, signature: "s" }] }),
			...turn.flatMap(({ name, args }, index) => [
				buildDelta({
					tool_calls: [
						{ index, id: `call-${index}`, type: "function", function: { name, arguments: "" } },
					],
				}),
				...splitHalves(JSON.stringify(args)).map((part) =>
					buildDelta({ tool_calls: [{ index, function: { arguments: part } }] }),
				),
			]),
			buildDelta({}, "tool_calls"),
		]);
	}
	const getToolResults = () =>
		(sent.at(-1)?.messages ?? [])
			.filter(({ role }) => role === "tool")
			.map(({ content }) => removeRules(content ?? ""));
	return { sent, getToolResults, answerRequest };
}

export function stubFakeModel(...turns: Turn[]) {
	const { answerRequest, ...model } = createFakeModel(...turns);
	vi.stubGlobal(
		"fetch",
		vi.fn((_url: string, init: RequestInit) => Promise.resolve(answerRequest(init))),
	);
	return model;
}
