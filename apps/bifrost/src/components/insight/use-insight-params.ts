"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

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
	const search = useSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const buildHref = useCallback(
		(changes: Record<string, string | null>) => {
			const next = new URLSearchParams(search.toString());
			for (const [key, value] of Object.entries(changes)) {
				if (value === null || value === "") next.delete(key);
				else next.set(key, value);
			}
			const query = next.toString();
			return query ? `${pathname}?${query}` : pathname;
		},
		[search, pathname],
	);
	const update = useCallback(
		(changes: Record<string, string | null>) =>
			router.replace(buildHref(changes), { scroll: false }),
		[router, buildHref],
	);
	return { get: (key: string) => search.get(key), update, hrefWith: buildHref };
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
