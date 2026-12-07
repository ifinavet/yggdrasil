import type { MetadataRoute } from "next";

type SitemapSources = {
	events: Array<{ _id: string; slug?: string }>;
	jobListings: Array<{ _id: string }>;
	pages: Array<{ identifier: string; updatedAt: number }>;
};

const staticPaths = [
	"",
	"/events",
	"/job-listings",
	"/companies",
	"/organization",
	"/students",
	"/contact",
];

export function eventPath(event: { _id: string; slug?: string }) {
	return `/events/${encodeURIComponent(event.slug ?? event._id)}`;
}

export function infoPagePath(identifier: string) {
	return `/info/${encodeURIComponent(identifier)}`;
}

export function buildSitemap(baseUrl: string, sources: SitemapSources): MetadataRoute.Sitemap {
	return [
		...staticPaths.map((path) => ({ url: `${baseUrl}${path}` })),
		...sources.events.map((event) => ({
			url: `${baseUrl}${eventPath(event)}`,
		})),
		...sources.jobListings.map((listing) => ({
			url: `${baseUrl}/job-listings/${listing._id}`,
		})),
		...sources.pages.map((page) => ({
			url: `${baseUrl}${infoPagePath(page.identifier)}`,
			lastModified: new Date(page.updatedAt),
		})),
	];
}
