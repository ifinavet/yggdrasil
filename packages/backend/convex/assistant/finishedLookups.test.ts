import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { FinishedLookups } from "./finishedLookups";

const buildCall = (toolCallId: string) => ({ toolCallId, toolName: "get_events", input: {} });
const buildRound = (toolCallId: string): ModelMessage[] => [
	{ role: "assistant", content: [{ type: "tool-call", ...buildCall(toolCallId) }] },
	{
		role: "tool",
		content: [
			{
				type: "tool-result",
				toolCallId,
				toolName: "get_events",
				output: { type: "text", value: `Svar ${toolCallId}` },
			},
		],
	},
];

describe("finished lookups", () => {
	it("late result from an earlier try", () => {
		const lookups = new FinishedLookups();
		lookups.addResult(buildCall("late"), { text: "Svar late" });
		lookups.addResult(buildCall("new"), { text: "Svar new" });
		lookups.finishRound(buildRound("new"));
		expect(lookups.collect()).toEqual([...buildRound("new"), ...buildRound("late")]);
		expect(lookups.collect()).toHaveLength(4);
	});
});
