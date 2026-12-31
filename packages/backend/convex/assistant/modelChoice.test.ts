import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertDocument, setupIntern } from "../../test/assistant";
import { stubFakeModel, type Turn } from "../../test/fakeModel";
import { insertEvent } from "../../test/fixtures";
import { api } from "../_generated/api";
import { ModelChoice } from "./modelChoice";

const HAIKU = "anthropic/claude-haiku-5.5";
const SONNET = "anthropic/claude-sonnet-5.6";
const CHANGE = {
	name: "propose_action",
	args: {
		action: "events.setChecklistStep",
		input: { event: "Testarrangement", step: "food" },
	},
};
const FIND_ACTIONS: Turn = [{ name: "find_actions", args: {} }];
const LOOKUP: Turn = [{ name: "list_documents", args: {} }];

const buildSteps = (...toolNames: string[]) =>
	toolNames.map((toolName) => ({ toolCalls: [{ toolName }] }));

async function askModel(...turns: Turn[]) {
	const { t, companyId, intern } = await setupIntern();
	await insertEvent(t, companyId);
	await insertDocument(t, "guide", "Bestill mat til bedpres.");
	const model = stubFakeModel(...turns);
	const { answer } = await intern.action(api.assistant.chat.ask, {
		question: "Maten er bestilt",
		questionId: "q1",
	});
	return { ...model, answer, models: model.sent.map((request) => request.model) };
}

beforeEach(() => {
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.stubEnv("ASSISTANT_FIRST_MODEL", HAIKU);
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
		{ name: "two lookups", steps: buildSteps("search_documents", "read_document"), model: HAIKU },
		{ name: "three lookups", steps: buildSteps("get_events", "get_events", "x"), model: SONNET },
		{ name: "change", steps: buildSteps("find_actions"), model: SONNET },
		{ name: "event figures", steps: buildSteps("get_event_figures"), model: SONNET },
		{ name: "event visits", steps: buildSteps("get_event_traffic"), model: SONNET },
		{ name: "statistics", steps: buildSteps("get_events", "get_statistics"), model: SONNET },
		{ name: "study programs", steps: buildSteps("get_study_programs"), model: SONNET },
		{ name: "early proposal", steps: buildSteps("propose_action"), model: SONNET },
	])("$name", ({ steps, model }) => {
		const choice = new ModelChoice();
		for (const step of steps) choice.finishStep(step);
		expect(choice.chooseModel().modelId).toBe(model);
		expect(choice.canPropose()).toBe(model === SONNET);
	});

	it.each([
		{ name: "unset first model", first: "", main: "", model: SONNET },
		{ name: "other main model", first: "", main: "anthropic/claude-opus-5.6" },
	])("$name", ({ first, main, model = main }) => {
		vi.stubEnv("ASSISTANT_FIRST_MODEL", first);
		vi.stubEnv("ASSISTANT_MODEL", main);
		const choice = new ModelChoice();
		expect(choice.chooseModel().modelId).toBe(model);
		expect(choice.canPropose()).toBe(true);
	});
});

describe("answers with a small first model", () => {
	it.each<{ name: string; turns: Turn[]; expected: string[] }>([
		{ name: "small question", turns: [LOOKUP, LOOKUP, "Svar."], expected: [HAIKU, HAIKU, HAIKU] },
		{
			name: "large question",
			turns: [LOOKUP, LOOKUP, LOOKUP, LOOKUP, "Svar."],
			expected: [HAIKU, HAIKU, HAIKU, SONNET, SONNET],
		},
		{ name: "change", turns: [FIND_ACTIONS, [CHANGE], ""], expected: [HAIKU, SONNET, SONNET] },
	])("$name", async ({ turns, expected }) => {
		const { models, sent } = await askModel(...turns);
		expect(models).toEqual(expected);
		for (const [index, { messages, tools }] of sent.entries()) {
			const previous = sent[index - 1] ?? { messages: [], tools };
			expect(messages.slice(0, previous.messages.length)).toEqual(previous.messages);
			expect(tools).toEqual(previous.tools);
		}
	});

	it("leaves every proposal to the main model", async () => {
		const { answer, models, getToolResults } = await askModel([CHANGE], [CHANGE], "");
		expect(models).toEqual([HAIKU, SONNET, SONNET]);
		expect(getToolResults()).toEqual([
			expect.stringContaining("Foreslå det på nytt"),
			expect.stringContaining("ikke lagret ennå"),
		]);
		expect(answer.proposals).toHaveLength(1);
	});
});
