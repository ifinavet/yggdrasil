import { describe, expect, it } from "vitest";
import { buildSitemap } from "./sitemap";

const baseUrl = "https://ifinavet.no";
const empty = { events: [], jobListings: [], pages: [] };
const listSitemapUrls = (sources: Parameters<typeof buildSitemap>[1]) =>
	buildSitemap(baseUrl, sources).map((entry) => entry.url);

describe("buildSitemap", () => {
	it("lists the public overview pages", () => {
		expect(listSitemapUrls(empty)).toEqual([
			"https://ifinavet.no",
			"https://ifinavet.no/events",
			"https://ifinavet.no/job-listings",
			"https://ifinavet.no/companies",
			"https://ifinavet.no/organization",
			"https://ifinavet.no/students",
			"https://ifinavet.no/contact",
		]);
	});

	it("gives events that share a slug their own url", () => {
		const events = [
			{ _id: "e1", slug: "v27-tbd-1RX2" },
			{ _id: "e2", slug: "v27-tbd-1RX2" },
		];
		const result = listSitemapUrls({ ...empty, events });
		expect(result).toContain("https://ifinavet.no/events/e1");
		expect(result).toContain("https://ifinavet.no/events/e2");
	});

	it("dates info pages by last update and leaves events and job listings undated", () => {
		const entries = buildSitemap(baseUrl, {
			...empty,
			events: [{ _id: "e1" }],
			jobListings: [{ _id: "j1" }],
			pages: [{ identifier: "personvernerklaering", updatedAt: 9000 }],
		});
		expect(entries).toContainEqual({ url: "https://ifinavet.no/events/e1" });
		expect(entries).toContainEqual({ url: "https://ifinavet.no/job-listings/j1" });
		expect(entries).toContainEqual({
			url: "https://ifinavet.no/info/personvernerklaering",
			lastModified: new Date(9000),
		});
	});
});
