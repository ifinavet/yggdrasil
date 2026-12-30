import { describe, expect, it } from "vitest";
import { buildScopeArgs, formatScopeLabel, formatScopeValue, LIFETIME } from "./leaderboard-scope";

describe("leaderboard scope", () => {
	const autumn = { semester: "høst", year: 2026 } as const;

	it("describes a semester", () => {
		expect(formatScopeValue(autumn)).toBe("2026-høst");
		expect(formatScopeLabel(autumn)).toBe("Høst 2026");
		expect(buildScopeArgs(autumn)).toEqual({ semester: autumn });
	});

	it("describes the lifetime scope without a semester filter", () => {
		expect(formatScopeValue(LIFETIME)).toBe("totalt");
		expect(formatScopeLabel(LIFETIME)).toBe("Gjennom tidene");
		expect(buildScopeArgs(LIFETIME)).toEqual({});
	});
});
