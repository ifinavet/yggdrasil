import { api } from "@workspace/backend/convex/api";
import { MIDGARD_URL } from "@workspace/shared/constants";
import { fetchQuery } from "convex/nextjs";
import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";
import { buildSitemap } from "@/lib/sitemap";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	"use cache";
	cacheLife("hours");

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
