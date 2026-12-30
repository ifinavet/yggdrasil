import type { MetadataRoute } from "next";

type SitemapSources = {
	events: Array<{ _id: string }>;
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

export function buildEventPath(event: { _id: string }) {
	return `/events/${event._id}`;
}

export function buildInfoPagePath(identifier: string) {
	return `/info/${encodeURIComponent(identifier)}`;
}

export function buildSitemap(baseUrl: string, sources: SitemapSources): MetadataRoute.Sitemap {
	return [
		...staticPaths.map((path) => ({ url: `${baseUrl}${path}` })),
		...sources.events.map((event) => ({
			url: `${baseUrl}${buildEventPath(event)}`,
		})),
		...sources.jobListings.map((listing) => ({
			url: `${baseUrl}/job-listings/${listing._id}`,
		})),
		...sources.pages.map((page) => ({
			url: `${baseUrl}${buildInfoPagePath(page.identifier)}`,
			lastModified: new Date(page.updatedAt),
		})),
	];
}
