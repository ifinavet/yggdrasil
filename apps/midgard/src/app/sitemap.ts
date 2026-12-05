import { api } from "@workspace/backend/convex/api";
import { MIDGARD_URL } from "@workspace/shared/constants";
import { fetchQuery } from "convex/nextjs";
import type { MetadataRoute } from "next";
import { buildSitemap } from "@/lib/sitemap";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const [eventsByMonth, jobListings, pages] = await Promise.all([
		fetchQuery(api.events.queries.getCurrentSemester, { isExternal: false }),
		fetchQuery(api.jobListings.queries.getAllPublishedAndActive, {}),
		fetchQuery(api.pages.queries.getAll, {}),
	]);

	return buildSitemap(MIDGARD_URL, {
		events: Object.values(eventsByMonth).flat(),
		jobListings,
		pages,
	});
}
