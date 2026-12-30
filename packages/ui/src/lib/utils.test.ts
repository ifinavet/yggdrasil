import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn", () => {
	it.each([
		["text-caption", "text-primary", "text-caption text-primary"],
		["text-sm", "text-caption", "text-caption"],
	])("merges %s with %s", (first, second, merged) => {
		expect(cn(first, second)).toBe(merged);
	});
});
