import { sum } from "@workspace/shared/utils";
import { z } from "zod";

const tokenLog = z.object({
	calls: z.number(),
	inputTokens: z.number(),
	cacheReadTokens: z.number().default(0),
	cacheWriteTokens: z.number().default(0),
	outputTokens: z.number(),
	costUsd: z.number().default(0),
});

export function requireKey() {
	if (!process.env.OPENROUTER_API_KEY)
		throw new Error("Set OPENROUTER_API_KEY to record. This calls the real model.");
}

export function sumTokens(calls: readonly (readonly unknown[])[]) {
	const logs = calls.flatMap(([, details]) => tokenLog.safeParse(details).data ?? []);
	return {
		requests: sum(logs, (log) => log.calls),
		inputTokens: sum(logs, ({ inputTokens }) => inputTokens),
		cacheReadTokens: sum(logs, ({ cacheReadTokens }) => cacheReadTokens),
		cacheWriteTokens: sum(logs, ({ cacheWriteTokens }) => cacheWriteTokens),
		outputTokens: sum(logs, ({ outputTokens }) => outputTokens),
		costUsd: sum(logs, ({ costUsd }) => costUsd),
	};
}
