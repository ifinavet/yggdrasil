"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { getFolderName } from "@workspace/shared/constants";
import { hasSearchWords, matchesSearch } from "@workspace/shared/utils";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { SearchField } from "@workspace/ui/components/search-field";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import { type ReactNode, useDeferredValue, useState } from "react";
import { compareFolders, getFolderDetails } from "@/constants/resource-constants";
import { FolderCard } from "./folder-card";
import ResourceCard from "./resource-card";
import { RESOURCE_GRID } from "./resource-grid-classes";
import { ResourcesSkeleton } from "./resources-skeleton";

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
			<div className={RESOURCE_GRID}>{children}</div>
		</section>
	);
}

export default function ResourcesGrid({ folder }: Readonly<{ folder?: string }>) {
	const { isAuthenticated } = useConvexAuth();
	const resources = useQuery(api.pages.queries.getAllGroupedByTag, isAuthenticated ? {} : "skip");
	const favorites = useQuery(api.pages.favorites.listUserFavorites, isAuthenticated ? {} : "skip");
	const [searchText, setSearchText] = useState("");
	const search = useDeferredValue(searchText);

	if (!resources || !favorites) return <ResourcesSkeleton />;

	const isSearching = hasSearchWords(search);
	const isShown = (resource: Doc<"resources">) => {
		if (!isSearching) return !folder || getFolderName(resource) === folder;
		const { title, excerpt, tag = "", content } = resource;
		return matchesSearch([title, excerpt, tag, content.replaceAll(HTML_TAG, " ")], search);
	};
	const showCards = (visibleResources: Doc<"resources">[]) =>
		visibleResources.map((resource) => <ResourceCard key={resource._id} resource={resource} />);

	const folders = [...resources.groupedByTag].sort((a, b) => compareFolders(a.tag, b.tag));
	const showFolder = ({ tag, resources }: (typeof folders)[number]) => (
		<FolderCard key={tag} name={tag} count={resources.length} />
	);
	const favoriteIds = new Set(favorites.resources.map(({ _id }) => _id));
	const sortFavorites = (visibleResources: Doc<"resources">[]) => [
		...visibleResources.filter(({ _id }) => favoriteIds.has(_id)),
		...visibleResources.filter(({ _id }) => !favoriteIds.has(_id)),
	];
	const groups = folders
		.filter(({ tag }) => isSearching || tag === folder)
		.map(({ tag, resources }) => ({
			tag,
			visibleResources: sortFavorites(isSearching ? resources.filter(isShown) : resources),
		}))
		.filter(({ visibleResources }) => visibleResources.length > 0);
	const isShowingFolders = !isSearching && !folder;
	const unpublished = resources.unpublishedResources.filter(
		(resource) => isShown(resource) && !(isShowingFolders && favoriteIds.has(resource._id)),
	);

	return (
		<div className="flex flex-col gap-8">
			<SearchField
				value={searchText}
				onChange={setSearchText}
				placeholder="Søk i alle ressursene"
				className="sm:w-96"
			/>

			{isShowingFolders && favorites.folders.length + favorites.resources.length > 0 && (
				<Section title="Favoritter">
					{folders.filter(({ tag }) => favorites.folders.includes(tag)).map(showFolder)}
					{showCards(favorites.resources)}
				</Section>
			)}

			{isShowingFolders && favorites.folders.length < folders.length && (
				<Section title="Mapper">
					{folders.filter(({ tag }) => !favorites.folders.includes(tag)).map(showFolder)}
				</Section>
			)}

			{!isShowingFolders && groups.length + unpublished.length === 0 && (
				<EmptyState title="Ingen treff">
					{isSearching ? "Prøv færre eller andre ord." : "Det er ingen ressurser i denne mappen."}
				</EmptyState>
			)}

			{groups.map(({ tag, visibleResources }) => (
				<Section key={tag} title={tag} description={getFolderDetails(tag).description}>
					{showCards(visibleResources)}
				</Section>
			))}

			{unpublished.length > 0 && (
				<Section title="Upubliserte ressurser">{showCards(unpublished)}</Section>
			)}
		</div>
	);
}
