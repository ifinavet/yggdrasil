"use client";

import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { buildJobListingOrderUrl } from "@workspace/shared/job-listing-orders";
import type { ComponentProps } from "react";

export default function JobListingOrderLink(props: Readonly<Omit<ComponentProps<"a">, "href">>) {
	return (
		<a
			{...props}
			href={buildJobListingOrderUrl(getHuginUrl())}
			target="_blank"
			rel="noopener noreferrer"
		/>
	);
}
