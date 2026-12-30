import { expect, it, vi } from "vitest";
import { z } from "zod";
import { hashRequest, readRecording, searchCall, writeRecording } from "./recordings";
import { buildQueriesRequest, type QueriesRequest, SEARCH_TOOL } from "./requests";
import { SUBJECTS } from "./subjects";
import { requireKey } from "./usage";

const COMPLETIONS_URL = "https://openrouter.ai/api/v1/chat/completions";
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

async function writeQueries(request: QueriesRequest) {
	const response = await fetch(COMPLETIONS_URL, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(request),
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
	const saved = readRecording("queries");
	const recording: typeof saved = {};
	const remaining = [];
	for (const { id, question } of SUBJECTS) {
		const request = await buildQueriesRequest(question);
		const hash = hashRequest(request);
		const entry = saved[hash];
		if (entry) recording[hash] = entry;
		else remaining.push({ id, question, request, hash });
	}
	const failures: string[] = [];
	let totalCost = 0;
	for (let start = 0; start < remaining.length; start += PARALLEL_QUESTIONS) {
		await Promise.all(
			remaining
				.slice(start, start + PARALLEL_QUESTIONS)
				.map(async ({ id, question, request, hash }) => {
					try {
						const { call, cost } = await writeQueries(request);
						recording[hash] = { question, call };
						totalCost += cost;
					} catch (error) {
						failures.push(`${id}: ${error}`);
					}
				}),
		);
		writeRecording("queries", { ...saved, ...recording });
	}
	writeRecording("queries", recording);
	console.log(`Recorded ${Object.keys(recording).length} questions for $${totalCost.toFixed(4)}.`);
	expect(failures, "Run the command again to ask only the missing questions.").toEqual([]);
});
