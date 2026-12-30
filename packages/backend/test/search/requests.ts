import { vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { SMALL_MODEL } from "../../convex/assistant/model";
import { INSTRUCTIONS } from "../../convex/assistant/searchWords";
import { setupIntern } from "../assistant";
import { createFakeModel } from "../fakeModel";
import { hashRequest } from "./recordings";

export const SEARCH_TOOL = "search_documents";

const ASKED_AT = Date.parse("2026-12-30T12:00:00Z");

export type QueriesRequest = Awaited<ReturnType<typeof buildQueriesRequest>>;

export const hashWordsRequest = (content: string) =>
	hashRequest({ model: SMALL_MODEL, instructions: INSTRUCTIONS, content });

export async function buildQueriesRequest(question: string) {
	const model = createFakeModel("Svar");
	vi.stubGlobal("fetch", (_url: string, init: RequestInit) =>
		Promise.resolve(model.answerRequest(init)),
	);
	vi.stubEnv("OPENROUTER_API_KEY", "unused");
	vi.useFakeTimers({ toFake: ["Date"], now: ASKED_AT });
	try {
		const { intern } = await setupIntern();
		await intern.action(api.assistant.chat.ask, { question, questionId: "measurement" });
	} finally {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
	}
	const [request] = model.sent;
	if (!request) throw new Error("The assistant sent no request.");
	return {
		...request,
		tools: request.tools.filter((tool) => tool.function.name === SEARCH_TOOL),
		parallel_tool_calls: false,
		stream: false,
		stream_options: undefined,
	};
}
