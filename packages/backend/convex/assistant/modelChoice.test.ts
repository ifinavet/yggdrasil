import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertDocument, setupIntern } from "../../test/assistant";
import { stubFakeModel, type Turn } from "../../test/fakeModel";
import { insertEvent } from "../../test/fixtures";
import { api } from "../_generated/api";
import { ModelChoice } from "./modelChoice";

const HAIKU = "anthropic/claude-haiku-5.5";
const SONNET = "anthropic/claude-sonnet-5.6";
const OPUS = "anthropic/claude-opus-5.6";
const CHANGE = {
	name: "propose_action",
	args: {
		action: "events.setChecklistStep",
		input: { event: "Testarrangement", step: "food" },
	},
};
const FIND_ACTIONS: Turn = [{ name: "find_actions", args: {} }];
const FORECAST: Turn = [{ name: "get_forecast", args: {} }];
const LOOKUP: Turn = [{ name: "list_documents", args: {} }];

const buildSteps = (...toolNames: string[]) =>
	toolNames.map((toolName) => ({ toolCalls: [{ toolName }] }));

async function askModel(...turns: Turn[]) {
	const { t, companyId, intern } = await setupIntern();
	await insertEvent(t, companyId);
	await insertDocument(t, "guide", "Bestill mat til bedpres.");
	const model = stubFakeModel(...turns);
	await intern.action(api.assistant.chat.ask, {
		question: "Maten er bestilt",
		questionId: "q1",
	});
	return { ...model, models: model.sent.map((request) => request.model) };
}

beforeEach(() => {
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("chosen model", () => {
	it.each([
		{ name: "first step", steps: [], model: HAIKU },
		{ name: "many lookups", steps: buildSteps(...Array(5).fill("get_events")), model: HAIKU },
		{ name: "change", steps: buildSteps("find_actions", "propose_action"), model: HAIKU },
		{ name: "statistics", steps: buildSteps("get_statistics"), model: HAIKU },
		{ name: "code search", steps: buildSteps("search_code"), model: HAIKU },
		{ name: "code", steps: buildSteps("search_code", "read_code"), model: SONNET },
		{ name: "event figures", steps: buildSteps("get_event_figures"), model: SONNET },
		{ name: "forecast", steps: buildSteps("get_forecast", "get_events"), model: SONNET },
	])("$name", ({ steps, model }) => {
		const choice = new ModelChoice();
		for (const step of steps) choice.finishStep(step);
		expect(choice.chooseModel().modelId).toBe(model);
	});

	it("from the environment", () => {
		vi.stubEnv("ASSISTANT_FIRST_MODEL", SONNET);
		vi.stubEnv("ASSISTANT_MODEL", OPUS);
		const choice = new ModelChoice();
		expect(choice.chooseModel().modelId).toBe(SONNET);
		choice.finishStep({ toolCalls: [{ toolName: "get_forecast" }] });
		expect(choice.chooseModel().modelId).toBe(OPUS);
	});
});

describe("models in an answer", () => {
	it.each<{ name: string; turns: Turn[]; expected: string[] }>([
		{ name: "lookups", turns: [LOOKUP, LOOKUP, "Svar."], expected: [HAIKU, HAIKU, HAIKU] },
		{
			name: "forecast",
			turns: [LOOKUP, FORECAST, LOOKUP, "Svar."],
			expected: [HAIKU, HAIKU, SONNET, SONNET],
		},
		{ name: "change", turns: [FIND_ACTIONS, [CHANGE], ""], expected: [HAIKU, HAIKU, HAIKU] },
	])("$name", async ({ turns, expected }) => {
		const { models, sent } = await askModel(...turns);
		expect(models).toEqual(expected);
		for (const [index, { messages, tools }] of sent.entries()) {
			const previous = sent[index - 1] ?? { messages: [], tools };
			expect(messages.slice(0, previous.messages.length)).toEqual(previous.messages);
			expect(tools).toEqual(previous.tools);
		}
	});
});
