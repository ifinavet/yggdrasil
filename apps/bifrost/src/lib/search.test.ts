import { describe, expect, it } from "vitest";
import { buildSearchFolds, matchesSearchText } from "./search";

describe("matchesSearchText", () => {
	it("matches everything without a search", () => {
		expect(matchesSearchText(["Bekk"], "  ")).toBe(true);
	});

	it("matches any text case-insensitively and ignores missing values", () => {
		expect(matchesSearchText([null, "Sommerjobb i Bekk"], " bekk ")).toBe(true);
		expect(matchesSearchText([undefined, "Bekk"], "Netcompany")).toBe(false);
	});

	it("matches company organization numbers as text", () => {
		expect(matchesSearchText(["Bekk", String(123456789)], "123456789")).toBe(true);
	});
});

describe("buildSearchFolds", () => {
	it("leaves the folds alone without a search", () => {
		expect(buildSearchFolds("  ")).toEqual({ key: "", open: undefined });
	});

	it("opens the folds under a new key for every new search", () => {
		expect(buildSearchFolds(" Bekk ")).toEqual({ key: "bekk", open: true });
		expect(buildSearchFolds("Bekk").key).not.toBe(buildSearchFolds("Netcompany").key);
	});
});
