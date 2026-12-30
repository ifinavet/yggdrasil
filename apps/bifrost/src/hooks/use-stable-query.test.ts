import { describe, expect, it } from "vitest";
import { getLatestResult } from "./use-stable-query";

describe("getLatestResult", () => {
	it("keeps the stored result while the same key reloads", () => {
		expect(getLatestResult({ key: "a", result: 1 }, { key: "a", result: undefined })).toBe(1);
	});

	it("drops the stored result while a new key loads", () => {
		expect(
			getLatestResult({ key: "a", result: 1 }, { key: "b", result: undefined }),
		).toBeUndefined();
	});

	it("takes the next result once it arrives", () => {
		expect(getLatestResult({ key: "a", result: 1 }, { key: "b", result: 2 })).toBe(2);
		expect(
			getLatestResult<number | null>({ key: "a", result: 1 }, { key: "a", result: null }),
		).toBeNull();
	});

	it("stays empty until the first result arrives", () => {
		expect(
			getLatestResult({ key: "", result: undefined }, { key: "", result: undefined }),
		).toBeUndefined();
	});
});
