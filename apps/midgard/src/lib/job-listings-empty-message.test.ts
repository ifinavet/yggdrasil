import { describe, expect, it } from "vitest";
import { formatEmptyListingsMessage } from "./job-listings-empty-message";

describe("formatEmptyListingsMessage", () => {
	it("says there are no listings when no filter is active", () => {
		expect(formatEmptyListingsMessage(false)).toBe("Det er ingen stillingsannonser akkurat nå.");
	});

	it("says none match when a filter is active", () => {
		expect(formatEmptyListingsMessage(true)).toBe(
			"Ingen stillingsannonser passer med filteret ditt.",
		);
	});
});
