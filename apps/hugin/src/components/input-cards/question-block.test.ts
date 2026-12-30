import { describe, expect, it } from "vitest";
import { formatErrorText } from "./question-block";

describe("formatErrorText", () => {
	it("joins string and object messages and skips empty ones", () => {
		expect(formatErrorText([undefined, "", "Skriv navnet.", { message: "Annet" }])).toBe(
			"Skriv navnet., Annet",
		);
	});

	it("returns undefined when there is no message", () => {
		expect(formatErrorText([])).toBeUndefined();
		expect(formatErrorText([undefined, ""])).toBeUndefined();
	});
});
