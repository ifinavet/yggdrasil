"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { type SearchChanges, useSearchState } from "@/hooks/use-search-state";

export const INSIGHT_TABS = [
	{ key: "oppmote", label: "Oppmøte" },
	{ key: "ettersporsel", label: "Etterspørsel" },
	{ key: "studenter", label: "Studenter" },
	{ key: "bedrifter", label: "Bedrifter" },
	{ key: "inntekter", label: "Inntekter" },
] as const;

type InsightTab = (typeof INSIGHT_TABS)[number]["key"];

export function parseTab(value: string | null): InsightTab {
	return INSIGHT_TABS.find((tab) => tab.key === value)?.key ?? "oppmote";
}

export function useInsightParams() {
	const router = useRouter();
	const { get, buildHref } = useSearchState();
	const update = useCallback(
		(changes: SearchChanges) => router.replace(buildHref(changes), { scroll: false }),
		[router, buildHref],
	);
	return { get, update, buildHref };
}

const PHONE_QUERY = "(max-width: 760px)";

export function useMediaQuery(query: string) {
	const [matches, setMatches] = useState(false);
	useEffect(() => {
		const list = window.matchMedia(query);
		setMatches(list.matches);
		const handleQueryChange = (event: MediaQueryListEvent) => setMatches(event.matches);
		list.addEventListener("change", handleQueryChange);
		return () => list.removeEventListener("change", handleQueryChange);
	}, [query]);
	return matches;
}

export function useIsPhone() {
	return useMediaQuery(PHONE_QUERY);
}
