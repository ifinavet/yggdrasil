"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";

export type SearchChanges = Record<string, string | null>;

export function useSearchState() {
	const search = useSearchParams();
	const pathname = usePathname();
	const buildHref = useCallback(
		(changes: SearchChanges) => {
			const params = new URLSearchParams(search.toString());
			for (const [key, value] of Object.entries(changes)) {
				if (value === null || value === "") params.delete(key);
				else params.set(key, value);
			}
			const query = params.toString();
			return query ? `${pathname}?${query}` : pathname;
		},
		[search, pathname],
	);
	const replace = useCallback(
		(changes: SearchChanges) => window.history.replaceState(null, "", buildHref(changes)),
		[buildHref],
	);
	const push = useCallback(
		(changes: SearchChanges) =>
			window.history.pushState({ isPushed: true }, "", buildHref(changes)),
		[buildHref],
	);
	const close = useCallback(
		(changes: SearchChanges) => {
			if (window.history.state?.isPushed) window.history.back();
			else replace(changes);
		},
		[replace],
	);
	return { get: (key: string) => search.get(key), buildHref, replace, push, close };
}
