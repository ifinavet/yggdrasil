"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { useQuery } from "convex/react";
import { compareTopics } from "@/constants/resource-constants";
import ResourceCard from "../resources/resource-card";
import { TopicCard } from "../resources/topic-card";

export default function FavoriteResources() {
	const { isAuthenticated } = useConvexAuth();
	const favorites = useQuery(api.pages.favorites.mine, isAuthenticated ? {} : "skip");
	if (!favorites) return null;

	const { topics, resources } = favorites;
	if (topics.length + resources.length === 0) {
		return (
			<EmptyState title="Ingen favoritter">
				Trykk på stjernen på en ressurs eller en mappe for å få den hit.
			</EmptyState>
		);
	}
	return (
		<div className="flex flex-col gap-4">
			{topics.sort(compareTopics).map((topic) => (
				<TopicCard key={topic} topic={topic} />
			))}
			{resources.map((resource) => (
				<ResourceCard key={resource._id} resource={resource} />
			))}
		</div>
	);
}
