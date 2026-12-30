import { describe, expect, it } from "vitest";
import { getLatestResult } from "./use-stable-query";

describe("getLatestResult", () => {
	it("keeps the stored result during a reload", () => {
		expect(getLatestResult(1, undefined)).toBe(1);
	});

	it("takes the next result once it arrives", () => {
		expect(getLatestResult(1, 2)).toBe(2);
		expect(getLatestResult<number | null>(1, null)).toBeNull();
	});

	it("stays empty until the first result arrives", () => {
		expect(getLatestResult(undefined, undefined)).toBeUndefined();
	});
});
