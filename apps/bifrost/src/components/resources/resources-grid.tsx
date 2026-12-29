"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { matchesSearch } from "@workspace/shared/utils";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { SearchField } from "@workspace/ui/components/search-field";
import { Separator } from "@workspace/ui/components/separator";
import { Spinner } from "@workspace/ui/components/spinner";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import { useState } from "react";
import ResourceCard from "./resource-card";

const HTML_TAG = /<[^<>]*>/g;

function ResourceCards({ resources }: Readonly<{ resources: Doc<"resources">[] }>) {
	return (
		<div className="grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
			{resources.map((resource) => (
				<ResourceCard key={resource._id} resource={resource} />
			))}
		</div>
	);
}

export default function ResourcesGrid() {
	const { isAuthenticated } = useConvexAuth();
	const resources = useQuery(api.pages.queries.getAllGroupedByTag, isAuthenticated ? {} : "skip");
	const [search, setSearch] = useState("");

	if (!resources) return <Spinner className="size-8" />;

	const matching = (all: Doc<"resources">[]) =>
		all.filter(({ title, excerpt, tag = "", content }) =>
			matchesSearch([title, excerpt, tag, content.replaceAll(HTML_TAG, " ")], search),
		);
	const groups = resources.groupedByTag
		.map(({ tag, resources }) => ({ tag, resources: matching(resources) }))
		.filter(({ resources }) => resources.length > 0);
	const unpublished = matching(resources.unpublishedResources);

	return (
		<div className="flex flex-col gap-6">
			<SearchField
				value={search}
				onChange={setSearch}
				placeholder="Søk i ressursene"
				className="sm:w-96"
			/>

			{groups.length + unpublished.length === 0 && (
				<EmptyState title="Ingen treff">Prøv færre eller andre ord.</EmptyState>
			)}

			{groups.map(({ tag, resources }) => (
				<div key={tag} className="flex flex-col gap-4">
					<Heading as="h2" size="xl">
						{tag}
					</Heading>
					<ResourceCards resources={resources} />
				</div>
			))}

			{unpublished.length > 0 && (
				<div className="flex flex-col gap-4">
					<Heading as="h2" size="xl">
						Upubliserte ressurser
					</Heading>
					<Separator />
					<ResourceCards resources={unpublished} />
				</div>
			)}
		</div>
	);
}
