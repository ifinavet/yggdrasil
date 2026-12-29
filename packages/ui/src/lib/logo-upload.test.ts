import { LOGO_MESSAGES } from "@workspace/shared/logo";
import { describe, expect, it } from "vitest";
import { LogoCompressionError } from "./logo-compression";
import { formatLogoUploadError } from "./logo-upload";

describe("formatLogoUploadError", () => {
	it("shows the compression problem", () => {
		expect(formatLogoUploadError(new LogoCompressionError(LOGO_MESSAGES.tooLarge), "Feil")).toBe(
			LOGO_MESSAGES.tooLarge,
		);
	});

	it("falls back to the shared upload message", () => {
		expect(formatLogoUploadError(new Error("network"))).toBe(LOGO_MESSAGES.uploadFailed);
	});

	it("falls back to the caller's message when given", () => {
		expect(formatLogoUploadError(new Error("network"), "Feil")).toBe("Feil");
	});
});
