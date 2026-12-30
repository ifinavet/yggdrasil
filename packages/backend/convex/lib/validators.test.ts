import { buildOnboardingSchema, uioEmailSchema } from "@workspace/shared/iam";
import { ConvexError } from "convex/values";
import { describe, expect, it } from "vitest";
import { parseOrThrow } from "./validators";

function captureRefusal(run: () => unknown) {
	try {
		run();
	} catch (error) {
		if (error instanceof ConvexError) return error.data;
		throw error;
	}
	throw new Error("Expected a refusal");
}

describe("parseOrThrow", () => {
	it("returns the parsed value, with the schema's changes to it", () => {
		expect(parseOrThrow(uioEmailSchema, " Kari@UiO.no ", "Ugyldig adresse.")).toBe("kari@uio.no");
	});

	it("refuses with the first issue only", () => {
		const schema = buildOnboardingSchema("ifinavet.no");
		const issues = schema.safeParse({}).error?.issues ?? [];
		expect(issues.length).toBeGreaterThan(1);
		expect(captureRefusal(() => parseOrThrow(schema, {}, "Ugyldig skjema."))).toBe(
			issues[0]?.message,
		);
	});

	it("falls back when the schema gives no issue", () => {
		const silent = { safeParse: () => ({ success: false as const, error: { issues: [] } }) };
		expect(captureRefusal(() => parseOrThrow(silent, {}, "Ugyldig skjema."))).toBe(
			"Ugyldig skjema.",
		);
	});
});
