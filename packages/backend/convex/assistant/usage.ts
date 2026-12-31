import { sum } from "@workspace/shared/utils";
import type { LanguageModelUsage, ProviderMetadata } from "ai";
import { z } from "zod";

type ModelCall = Readonly<{
	model?: string;
	inputTokens?: number;
	cacheReadTokens?: number;
	cacheWriteTokens?: number;
	outputTokens?: number;
	costUsd?: number;
}>;

type ModelResult = Readonly<{
	usage: LanguageModelUsage;
	response?: { modelId: string };
	providerMetadata?: ProviderMetadata;
}>;

const billedMetadata = z.object({
	openrouter: z.object({ usage: z.object({ cost: z.number() }) }),
});

export function toModelCall({ usage, response, providerMetadata }: ModelResult): ModelCall {
	const { cacheReadTokens, cacheWriteTokens } = usage.inputTokenDetails;
	return {
		model: response?.modelId,
		inputTokens: usage.inputTokens,
		cacheReadTokens,
		cacheWriteTokens,
		outputTokens: usage.outputTokens,
		costUsd: billedMetadata.safeParse(providerMetadata).data?.openrouter.usage.cost,
	};
}

export function logUsage(purpose: string, calls: readonly ModelCall[]) {
	const sumField = (field: Exclude<keyof ModelCall, "model">) =>
		sum(calls, (call) => call[field] ?? 0);
	console.info(`Tokens for ${purpose}`, {
		models: [...new Set(calls.flatMap(({ model }) => model ?? []))],
		calls: calls.length,
		inputTokens: sumField("inputTokens"),
		cacheReadTokens: sumField("cacheReadTokens"),
		cacheWriteTokens: sumField("cacheWriteTokens"),
		outputTokens: sumField("outputTokens"),
		costUsd: calls.every(({ costUsd }) => costUsd !== undefined) ? sumField("costUsd") : undefined,
	});
}
