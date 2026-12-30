import { describe, expect, it } from "vitest";
import { isRowClick } from "./row-click";

function buildClickTarget(interactiveAncestor: boolean) {
	return { closest: () => (interactiveAncestor ? ({} as Element) : null) };
}

function createRowStub(containsTarget: boolean) {
	return { contains: () => containsTarget };
}

describe("isRowClick", () => {
	it("accepts clicks on plain cell content", () => {
		expect(isRowClick(createRowStub(true), buildClickTarget(false))).toBe(true);
	});

	it("leaves clicks on buttons, inputs and links to the control itself", () => {
		expect(isRowClick(createRowStub(true), buildClickTarget(true))).toBe(false);
	});

	it("ignores clicks that bubble up from dialogs portaled out of the row", () => {
		expect(isRowClick(createRowStub(false), buildClickTarget(false))).toBe(false);
	});
});
