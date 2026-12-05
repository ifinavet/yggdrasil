import { describe, expect, it } from "vitest";
import { buildSitemap } from "./sitemap";

const baseUrl = "https://ifinavet.no";
const empty = { events: [], jobListings: [], pages: [] };
const urls = (sources: Parameters<typeof buildSitemap>[1]) =>
	buildSitemap(baseUrl, sources).map((entry) => entry.url);

describe("buildSitemap", () => {
	it("lists the public overview pages", () => {
		expect(urls(empty)).toEqual([
			"https://ifinavet.no",
			"https://ifinavet.no/events",
			"https://ifinavet.no/job-listings",
			"https://ifinavet.no/companies",
			"https://ifinavet.no/organization",
			"https://ifinavet.no/students",
			"https://ifinavet.no/contact",
		]);
	});

	it("uses the event slug and falls back to the id", () => {
		const result = urls({
			...empty,
			events: [
				{ _id: "e1", slug: "bedpres-bekk", _creationTime: 1 },
				{ _id: "e2", _creationTime: 2 },
			],
		});
		expect(result).toContain("https://ifinavet.no/events/bedpres-bekk");
		expect(result).toContain("https://ifinavet.no/events/e2");
	});

	it("dates job listings by publish time and info pages by last update", () => {
		const entries = buildSitemap(baseUrl, {
			...empty,
			jobListings: [{ _id: "j1", publishedAt: 5000, _creationTime: 1000 }],
			pages: [{ identifier: "personvernerklaering", updatedAt: 9000 }],
		});
		expect(entries).toContainEqual({
			url: "https://ifinavet.no/job-listings/j1",
			lastModified: new Date(5000),
		});
		expect(entries).toContainEqual({
			url: "https://ifinavet.no/info/personvernerklaering",
			lastModified: new Date(9000),
		});
	});
});
