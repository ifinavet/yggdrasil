import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { MINUTE_MS } from "@workspace/shared/time";
import { useAction, useConvex } from "convex/react";
import { useEffect, useState } from "react";
import { floorToMinute } from "@/hooks/use-minute";

const { list, refresh } = api.assistant.suggestions;

const buildListArgs = () => ({ now: floorToMinute(Date.now()) });

export function usePreloadSuggestions() {
	const convex = useConvex();
	const { isAuthenticated } = useConvexAuth();
	return () => {
		if (isAuthenticated)
			convex.prewarmQuery({
				query: list,
				args: buildListArgs(),
				extendSubscriptionFor: MINUTE_MS,
			});
	};
}

export function useSuggestions() {
	const convex = useConvex();
	const { isAuthenticated } = useConvexAuth();
	const refreshSuggestions = useAction(refresh);
	const [suggestions, setSuggestions] = useState<string[]>();

	useEffect(() => {
		if (!isAuthenticated) return;
		let isCancelled = false;
		const loadQuestions = async () => await convex.query(list, buildListArgs());
		async function showQuestions() {
			const questions = await loadQuestions().catch(() => []);
			if (!isCancelled) setSuggestions(questions);
		}
		void showQuestions();
		void refreshSuggestions().catch(() => null);
		return () => {
			isCancelled = true;
		};
	}, [convex, isAuthenticated, refreshSuggestions]);

	return suggestions;
}
