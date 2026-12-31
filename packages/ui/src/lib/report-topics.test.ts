import { describe, expect, it } from "vitest";
import { parseReportTopic } from "./report-topics";

describe("parseReportTopic", () => {
	it.each([
		{ value: "comments", topic: "comments" },
		{ value: "toString", topic: null },
		{ value: "", topic: null },
		{ value: null, topic: null },
	])("reads $value as $topic", ({ value, topic }) => {
		expect(parseReportTopic(value)).toBe(topic);
	});
});
