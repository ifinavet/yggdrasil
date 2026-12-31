import { getAddressKeyTarget, isHighlightMoveKey } from "@workspace/ui/lib/address-keys";
import { describe, expect, it } from "vitest";

const createKeyEvent = (name: string, ctrlKey = false) => ({ key: name, ctrlKey });
const open = { open: true, hasNavigated: false };
const navigated = { open: true, hasNavigated: true };
const closed = { open: false, hasNavigated: false };

describe("getAddressKeyTarget", () => {
	it("keeps Enter in the input until the user has moved through the suggestions", () => {
		expect(getAddressKeyTarget(createKeyEvent("Enter"), open)).toBe("input");
		expect(getAddressKeyTarget(createKeyEvent("Enter"), navigated)).toBe("suggestions");
	});

	it("keeps every key in the input while the suggestions are closed", () => {
		expect(getAddressKeyTarget(createKeyEvent("Enter"), closed)).toBe("input");
		expect(getAddressKeyTarget(createKeyEvent("ArrowDown"), closed)).toBe("input");
	});

	it("keeps caret keys in the input while the suggestions are open", () => {
		expect(getAddressKeyTarget(createKeyEvent("Home"), navigated)).toBe("input");
		expect(getAddressKeyTarget(createKeyEvent("End"), navigated)).toBe("input");
	});

	it("sends navigation keys to the open suggestions", () => {
		expect(getAddressKeyTarget(createKeyEvent("ArrowDown"), open)).toBe("suggestions");
		expect(getAddressKeyTarget(createKeyEvent("ArrowUp"), open)).toBe("suggestions");
	});
});

describe("isHighlightMoveKey", () => {
	it("counts arrow keys and control vim bindings as navigation", () => {
		expect(isHighlightMoveKey(createKeyEvent("ArrowDown"))).toBe(true);
		expect(isHighlightMoveKey(createKeyEvent("ArrowUp"))).toBe(true);
		expect(isHighlightMoveKey(createKeyEvent("n", true))).toBe(true);
		expect(isHighlightMoveKey(createKeyEvent("k", true))).toBe(true);
	});

	it("ignores typing and plain letters", () => {
		expect(isHighlightMoveKey(createKeyEvent("n"))).toBe(false);
		expect(isHighlightMoveKey(createKeyEvent("Enter"))).toBe(false);
		expect(isHighlightMoveKey(createKeyEvent("a", true))).toBe(false);
	});
});
