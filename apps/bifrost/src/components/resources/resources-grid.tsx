"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { hasSearchWords, matchesSearch } from "@workspace/shared/utils";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { SearchField } from "@workspace/ui/components/search-field";
import { Spinner } from "@workspace/ui/components/spinner";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import { type ReactNode, useState } from "react";
import { compareTopics, resourceTopic, topicPath } from "@/constants/resource-constants";
import { PictureCard } from "./picture-card";
import ResourceCard from "./resource-card";

const HTML_TAG = /<[^<>]*>/g;

function Section({
	title,
	description,
	children,
}: Readonly<{ title: string; description?: string; children: ReactNode }>) {
	return (
		<section className="flex flex-col gap-4">
			<div>
				<Heading as="h2" size="xl">
					{title}
				</Heading>
				{description && <p className="text-sm text-muted-foreground">{description}</p>}
			</div>
			<div className="grid max-w-6xl grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{children}
			</div>
		</section>
	);
}

export default function ResourcesGrid({ topic }: Readonly<{ topic?: string }>) {
	const { isAuthenticated } = useConvexAuth();
	const resources = useQuery(api.pages.queries.getAllGroupedByTag, isAuthenticated ? {} : "skip");
	const [search, setSearch] = useState("");

	if (!resources) return <Spinner className="size-8" />;

	const searching = hasSearchWords(search);
	const isShown = ({ title, excerpt, tag = "", content }: Doc<"resources">) =>
		searching
			? matchesSearch([title, excerpt, tag, content.replaceAll(HTML_TAG, " ")], search)
			: !topic || tag === topic;
	const showCards = (shown: Doc<"resources">[]) =>
		shown.map((resource) => <ResourceCard key={resource._id} resource={resource} />);

	const folders = [...resources.groupedByTag].sort((a, b) => compareTopics(a.tag, b.tag));
	const groups = folders
		.filter(({ tag }) => searching || tag === topic)
		.map(({ tag, resources }) => ({
			tag,
			shown: searching ? resources.filter(isShown) : resources,
		}))
		.filter(({ shown }) => shown.length > 0);
	const unpublished = resources.unpublishedResources.filter(isShown);
	const showsFolders = !searching && !topic;

	return (
		<div className="flex flex-col gap-8">
			<SearchField
				value={search}
				onChange={setSearch}
				placeholder="Søk i alle ressursene"
				className="sm:w-96"
			/>

			{showsFolders && (
				<Section title="Temaer">
					{folders.map(({ tag, resources }) => (
						<PictureCard
							key={tag}
							href={topicPath(tag)}
							title={tag}
							note={`${resources.length} ${resources.length === 1 ? "ressurs" : "ressurser"}`}
							{...resourceTopic(tag)}
						/>
					))}
				</Section>
			)}

			{!showsFolders && groups.length + unpublished.length === 0 && (
				<EmptyState title="Ingen treff">
					{searching ? "Prøv færre eller andre ord." : "Det er ingen ressurser i dette temaet."}
				</EmptyState>
			)}

			{groups.map(({ tag, shown }) => (
				<Section key={tag} title={tag} description={resourceTopic(tag).description}>
					{showCards(shown)}
				</Section>
			))}

			{unpublished.length > 0 && (
				<Section title="Upubliserte ressurser">{showCards(unpublished)}</Section>
			)}
		</div>
	);
}
