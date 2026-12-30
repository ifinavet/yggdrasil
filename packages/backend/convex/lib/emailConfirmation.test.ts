import { describe, expect, it } from "vitest";
import {
	buildConfirmationFields,
	CONFIRMATION_TTL_MS,
	getConfirmationState,
	isValidEmailToken,
} from "./emailConfirmation";
import { generateLinkToken } from "./tokens";

describe("email confirmation", () => {
	it("stores a hash and expires confirmations after 24 hours", async () => {
		const token = generateLinkToken();
		expect(isValidEmailToken(token)).toBe(true);
		const fields = await buildConfirmationFields(token, 1000);
		expect(fields.tokenHash).not.toBe(token);
		expect(getConfirmationState(fields, 1000 + CONFIRMATION_TTL_MS - 1)).toBe("valid");
		expect(getConfirmationState(fields, 1000 + CONFIRMATION_TTL_MS)).toBe("expired");
		expect(getConfirmationState(null, 1000)).toBe("invalid");
	});
	it("rejects malformed tokens", () => {
		expect(isValidEmailToken("")).toBe(false);
		expect(isValidEmailToken("!".repeat(43))).toBe(false);
	});
});
