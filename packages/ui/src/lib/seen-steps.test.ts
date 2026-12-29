import { describe, expect, it } from "vitest";
import { findNextUnseenStep } from "./seen-steps";

describe("findNextUnseenStep", () => {
	const order = ["start", "calendars", "generate", "approve"] as const;

	it("picks the first available step that has not been seen", () => {
		expect(findNextUnseenStep(order, new Set(["calendars", "generate"]), [])).toBe("calendars");
		expect(findNextUnseenStep(order, new Set(["calendars", "generate"]), ["calendars"])).toBe(
			"generate",
		);
	});

	it("skips steps that do not apply to the current state", () => {
		expect(findNextUnseenStep(order, new Set(["approve"]), [])).toBe("approve");
	});

	it("returns null once every available step is seen", () => {
		expect(findNextUnseenStep(order, new Set(["start"]), ["start"])).toBeNull();
	});
});
