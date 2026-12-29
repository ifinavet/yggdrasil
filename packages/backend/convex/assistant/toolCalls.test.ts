import { describe, expect, it } from "vitest";
import { SourceList } from "./sources";
import { ToolCallLog } from "./toolCalls";

const createLinks = (count: number) =>
	Array.from({ length: count }, (_, index) => ({
		title: `Dokument ${index + 1}`,
		url: `https://ifinavet.no/${index + 1}`,
	}));

function recordCall(
	input: unknown,
	result: object = { type: "tool-result", output: { text: "" } },
) {
	const log = new ToolCallLog(new SourceList());
	const part = { toolCallId: "a", toolName: "tool" };
	log.record({ ...part, type: "tool-call", input });
	log.record({ ...part, type: "tool-error", ...result });
	return log.list()[0];
}

describe("ToolCallLog", () => {
	it.each([
		["a search", { queries: ["bedpres", "mat"] }, "bedpres, mat"],
		["a date", { input: { date: "2027-01-26" } }, "tirsdag 26. januar"],
		["an impossible date", { date: "2027-02-31" }, "2027-02-31"],
		["a long text", { query: "a".repeat(100) }, `${"a".repeat(80)} …`],
		["no input", {}, undefined],
	])("describes %s", (_, input, detail) => {
		expect(recordCall(input)).toEqual({ id: "1", name: "tool", detail });
	});

	it("keeps the first links and counts the rest", () => {
		const links = createLinks(7);
		const call = recordCall({}, { type: "tool-result", output: { text: "Mye tekst", links } });
		expect(call).toEqual({ id: "1", name: "tool", links: links.slice(0, 5), hiddenLinks: 2 });
	});

	it("marks a call that threw", () => {
		expect(recordCall({}, { type: "tool-error" })).toMatchObject({ outcome: "failed" });
	});
});
