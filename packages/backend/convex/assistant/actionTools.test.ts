import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../functions";
import { createActionTools } from "./actionTools";

const request = { action: "events.setChecklistStep", input: { event: "Kveld", step: "food" } };
const proposalId = "p1" as Id<"assistantProposals">;

async function suggestChange(runMutation: () => Promise<unknown>) {
	const proposals: Id<"assistantProposals">[] = [];
	const tools = createActionTools({ runMutation } as unknown as ActionCtx, proposals, false);
	const reply = await tools.propose_action.execute?.(request, {
		toolCallId: "1",
		messages: [],
		context: {},
	});
	return { proposals, reply };
}

beforeEach(() => {
	vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("a suggestion that fails", () => {
	it("is tried once more", async () => {
		const run = vi
			.fn()
			.mockRejectedValueOnce(new Error("timeout"))
			.mockResolvedValue({ proposalId });
		const { proposals, reply } = await suggestChange(run);
		expect(run).toHaveBeenCalledTimes(2);
		expect(proposals).toEqual([proposalId]);
		expect(reply).toEqual({ text: expect.stringContaining("ikke lagret ennå") });
	});

	it("is given up after the second try", async () => {
		const run = vi.fn().mockRejectedValue(new Error("timeout"));
		const { proposals, reply } = await suggestChange(run);
		expect(run).toHaveBeenCalledTimes(2);
		expect(proposals).toEqual([]);
		expect(reply).toEqual({ text: expect.stringContaining("feilet"), outcome: "failed" });
	});
});
