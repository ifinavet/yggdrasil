import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { useAction, useConvex } from "convex/react";
import { useEffect, useState } from "react";

export function useSuggestions() {
	const convex = useConvex();
	const { isAuthenticated } = useConvexAuth();
	const refresh = useAction(api.assistant.suggestions.refresh);
	const [suggestions, setSuggestions] = useState<string[]>();

	useEffect(() => {
		if (!isAuthenticated) return;
		let isCancelled = false;
		async function loadQuestions() {
			const now = Date.now();
			const refreshed = refresh().catch(() => null);
			if (!(await convex.query(api.assistant.suggestions.isReady, { now }))) await refreshed;
			return await convex.query(api.assistant.suggestions.list, { now });
		}
		async function showQuestions() {
			const questions = await loadQuestions().catch(() => []);
			if (!isCancelled) setSuggestions(questions);
		}
		void showQuestions();
		return () => {
			isCancelled = true;
		};
	}, [convex, isAuthenticated, refresh]);

	return suggestions;
}
