import { describe, expect, it } from "vitest";
import { hasSelectedAll, toggleSelection } from "./bulk-selection";

describe("toggleSelection", () => {
	it("adds a checked id without touching the original", () => {
		const selected = new Set(["a"]);
		expect([...toggleSelection(selected, "b", true)]).toEqual(["a", "b"]);
		expect([...selected]).toEqual(["a"]);
	});

	it("removes an unchecked id", () => {
		expect([...toggleSelection(new Set(["a", "b"]), "a", false)]).toEqual(["b"]);
	});
});

describe("hasSelectedAll", () => {
	it("is true only when every visible id is selected", () => {
		expect(hasSelectedAll(new Set(["a", "b", "c"]), ["a", "b"])).toBe(true);
		expect(hasSelectedAll(new Set(["a"]), ["a", "b"])).toBe(false);
	});

	it("is false when nothing is visible", () => {
		expect(hasSelectedAll(new Set(["a"]), [])).toBe(false);
	});
});
