import { MIDGARD_URL } from "@workspace/shared/constants";
import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
	return {
		rules: {
			userAgent: "*",
			allow: "/",
			disallow: ["/profile", "/sign-in", "/sign-up"],
		},
		sitemap: `${MIDGARD_URL}/sitemap.xml`,
	};
}
