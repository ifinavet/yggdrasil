import { openrouter } from "@openrouter/ai-sdk-provider";
import { ASSISTANT_TITLE } from "@workspace/shared/constants";
import { APICallError, LoadAPIKeyError } from "ai";
import { ConvexError } from "convex/values";

const DEFAULT_MODEL = "anthropic/claude-sonnet-5.6";
export const SMALL_MODEL = "anthropic/claude-haiku-5.5";

export const PROVIDER = { only: ["anthropic"], data_collection: "deny" as const };

export const CACHE_CONTROL = { type: "ephemeral" as const };

const UNAVAILABLE = "Assistenten svarer ikke akkurat nå. Prøv igjen om litt.";
const CONNECTION_ERROR = `${ASSISTANT_TITLE} får ikke brukt språkmodellen. Si fra til webansvarlig.`;

const STATUS_MESSAGES: Record<number, string> = {
	401: CONNECTION_ERROR,
	402: CONNECTION_ERROR,
	403: CONNECTION_ERROR,
	429: "Assistenten får for mange spørsmål akkurat nå. Prøv igjen om litt.",
};

export const getFirstModel = () =>
	openrouter.chat(process.env.ASSISTANT_FIRST_MODEL || SMALL_MODEL, {
		provider: PROVIDER,
		cache_control: CACHE_CONTROL,
		reasoning: { effort: "high" },
	});

export const getAnalysisModel = () =>
	openrouter.chat(process.env.ASSISTANT_MODEL || DEFAULT_MODEL, {
		provider: PROVIDER,
		cache_control: CACHE_CONTROL,
	});

export const getSmallModel = () =>
	openrouter.chat(SMALL_MODEL, { provider: PROVIDER, reasoning: { effort: "none" } });

export const getQuickModel = () =>
	openrouter.chat(SMALL_MODEL, { provider: PROVIDER, reasoning: { effort: "medium" } });

const getStatus = (error: unknown) =>
	APICallError.isInstance(error) ? error.statusCode : undefined;

export const getErrorCode = (error: unknown) =>
	getStatus(error) ?? (error instanceof Error && error.name);

export const isTemporaryError = (error: unknown) =>
	APICallError.isInstance(error) ? error.isRetryable : !LoadAPIKeyError.isInstance(error);

export function toModelError(error: unknown) {
	if (error instanceof ConvexError) return error;
	const status = getStatus(error);
	console.error("The model did not answer", getErrorCode(error));
	if (LoadAPIKeyError.isInstance(error)) return new ConvexError(CONNECTION_ERROR);
	return new ConvexError((status && STATUS_MESSAGES[status]) || UNAVAILABLE);
}
