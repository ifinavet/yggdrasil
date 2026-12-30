import { expect, it, vi } from "vitest";
import { z } from "zod";
import { api } from "../../convex/_generated/api";
import { setupIntern } from "../assistant";
import { createFakeModel } from "../fakeModel";
import { readRecording, searchCall, writeRecording } from "./recordings";
import { SUBJECTS } from "./subjects";
import { requireKey } from "./usage";

const COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions";
const SEARCH_TOOL = "search_documents";
const PARALLEL_QUESTIONS = 5;
const REQUEST_TIMEOUT_MS = 90_000;
const TIMEOUT_MS = 30 * 60_000;

const completion = z.object({
	choices: z
		.array(
			z.object({
				message: z.object({
					tool_calls: z
						.array(z.object({ function: z.object({ name: z.string(), arguments: z.string() }) }))
						.optional(),
				}),
			}),
		)
		.min(1),
	usage: z.object({ cost: z.number().optional() }).optional(),
});

async function captureRequest(question: string) {
	const model = createFakeModel("Svar");
	vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
		Promise.resolve(model.answerRequest(init)),
	);
	try {
		const { intern } = await setupIntern();
		await intern.action(api.assistant.chat.ask, { question, questionId: "measurement" });
	} finally {
		vi.unstubAllGlobals();
	}
	const [request] = model.sent;
	if (!request) throw new Error("The assistant sent no request.");
	return request;
}

async function writeQueries(request: Awaited<ReturnType<typeof captureRequest>>) {
	const response = await fetch(COMPLETIONS_URL, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			...request,
			tools: request.tools.filter((tool) => tool.function.name === SEARCH_TOOL),
			parallel_tool_calls: false,
			stream: false,
			stream_options: undefined,
		}),
		signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`OpenRouter answered ${response.status}.`);
	const { choices, usage } = completion.parse(await response.json());
	const call = choices[0]?.message.tool_calls?.find((tool) => tool.function.name === SEARCH_TOOL);
	if (!call) throw new Error("The model answered without searching.");
	return { call: searchCall.parse(JSON.parse(call.function.arguments)), cost: usage?.cost ?? 0 };
}

it("search queries from the model", { timeout: TIMEOUT_MS }, async () => {
	requireKey();
	vi.spyOn(console, "info").mockImplementation(() => undefined);
	const recording = readRecording("queries");
	const failures: string[] = [];
	let totalCost = 0;
	const remaining = SUBJECTS.filter(({ id }) => !recording[id]);
	for (let start = 0; start < remaining.length; start += PARALLEL_QUESTIONS) {
		const batch = [];
		for (const { id, question } of remaining.slice(start, start + PARALLEL_QUESTIONS))
			batch.push({ id, question, request: await captureRequest(question) });
		await Promise.all(
			batch.map(async ({ id, question, request }) => {
				try {
					const { call, cost } = await writeQueries(request);
					recording[id] = { question, call };
					totalCost += cost;
				} catch (error) {
					failures.push(`${id}: ${error}`);
				}
			}),
		);
		writeRecording("queries", recording);
	}
	console.log(`Recorded ${Object.keys(recording).length} questions for $${totalCost.toFixed(4)}.`);
	expect(failures, "Run the command again to ask only the missing questions.").toEqual([]);
});
