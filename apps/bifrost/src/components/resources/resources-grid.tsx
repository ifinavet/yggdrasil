"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { Separator } from "@workspace/ui/components/separator";
import { Spinner } from "@workspace/ui/components/spinner";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import ResourceCard from "./resource-card";

export default function ResourcesGrid() {
	const { isAuthenticated } = useConvexAuth();
	const resources = useQuery(api.pages.queries.getAllGroupedByTag, isAuthenticated ? {} : "skip");
	const hasEditRights = useQuery(api.auth.accessRights.checkRights, {
		right: ["admin", "super-admin", "editor"],
	});

	if (!resources) return <Spinner className="size-8" />;

	return (
		<div className="mx-4 flex flex-col gap-4">
			{resources.groupedByTag.map(({ tag, resources }) => (
				<div key={tag} className="flex flex-col gap-4">
					<Heading as="h4" size="xl" className="capitalize">
						{tag}
					</Heading>
					<div className="grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
						{resources.map((resource) => (
							<ResourceCard key={resource._id} resource={resource} />
						))}
					</div>
				</div>
			))}

			{resources?.unpublishedResources.length > 0 && hasEditRights && (
				<div className="flex flex-col gap-4">
					<Heading as="h4" size="xl">
						Upubliserte ressurser
					</Heading>
					<Separator />
					<div className="grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
						{resources.unpublishedResources.map((resource) => (
							<ResourceCard key={resource._id} resource={resource} />
						))}
					</div>
				</div>
			)}
		</div>
	);
}
