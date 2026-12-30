import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { buildEntryRedirect, ENTRY_PATH } from "./entry-redirect";

const ORIGIN = "https://bifrost.example.test";

function request(path: string, fetchSite?: string) {
	return new NextRequest(`${ORIGIN}${path}`, {
		headers: fetchSite ? { "sec-fetch-site": fetchSite } : {},
	});
}

describe("buildEntryRedirect", () => {
	it.each(["none", "cross-site", "same-site", undefined])(
		"sends a fresh visit to the front page on to the events (%s)",
		(fetchSite) => {
			expect(buildEntryRedirect(request("/", fetchSite))?.headers.get("location")).toBe(
				`${ORIGIN}${ENTRY_PATH}`,
			);
		},
	);

	it("keeps the front page when navigating from inside Bifrost", () => {
		expect(buildEntryRedirect(request("/", "same-origin"))).toBeUndefined();
	});

	it("leaves other pages alone", () => {
		expect(buildEntryRedirect(request("/companies", "none"))).toBeUndefined();
	});
});
