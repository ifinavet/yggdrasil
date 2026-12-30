"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { useQuery } from "convex/react";
import { compareFolders } from "@/constants/resource-constants";
import { FolderCard } from "../resources/folder-card";
import ResourceCard from "../resources/resource-card";
import { FavoritesSkeleton } from "./favorites-skeleton";

export default function FavoriteResources() {
	const { isAuthenticated } = useConvexAuth();
	const favorites = useQuery(api.pages.favorites.listUserFavorites, isAuthenticated ? {} : "skip");
	if (!favorites) return <FavoritesSkeleton />;

	const { folders, resources } = favorites;
	if (folders.length + resources.length === 0) {
		return (
			<EmptyState title="Ingen favoritter">
				Trykk på stjernen på en ressurs eller en mappe for å få den hit.
			</EmptyState>
		);
	}
	return (
		<div className="flex flex-col gap-4">
			{folders.sort(compareFolders).map((name) => (
				<FolderCard key={name} name={name} />
			))}
			{resources.map((resource) => (
				<ResourceCard key={resource._id} resource={resource} />
			))}
		</div>
	);
}
