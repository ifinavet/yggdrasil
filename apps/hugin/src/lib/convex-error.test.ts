import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";

describe("getConvexErrorMessage", () => {
	it("shows the message a Convex function threw", () => {
		expect(getConvexErrorMessage(new ConvexError("Bestillingsskjemaet er stengt."), "Feil")).toBe(
			"Bestillingsskjemaet er stengt.",
		);
	});

	it("leaves the English access marker out of the message", () => {
		const error = new ConvexError("Unauthorized: Du kan ikke fjerne deg selv.");
		expect(getConvexErrorMessage(error)).toBe("Du kan ikke fjerne deg selv.");
	});

	it("falls back for unexpected errors", () => {
		expect(getConvexErrorMessage(new Error("Server Error"), "Feil")).toBe("Feil");
		expect(getConvexErrorMessage(new ConvexError({ code: 1 }), "Feil")).toBe("Feil");
	});
});
