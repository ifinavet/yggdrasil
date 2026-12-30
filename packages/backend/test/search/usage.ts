import { z } from "zod";

const tokenLog = z.object({ inputTokens: z.number(), outputTokens: z.number() });

export function requireKey() {
	if (!process.env.OPENROUTER_API_KEY)
		throw new Error("Set OPENROUTER_API_KEY to record. This calls the real model.");
}

export function sumTokens(calls: readonly (readonly unknown[])[]) {
	const logs = calls.flatMap(([, details]) => tokenLog.safeParse(details).data ?? []);
	return {
		requests: logs.length,
		inputTokens: logs.reduce((sum, { inputTokens }) => sum + inputTokens, 0),
		outputTokens: logs.reduce((sum, { outputTokens }) => sum + outputTokens, 0),
	};
}
