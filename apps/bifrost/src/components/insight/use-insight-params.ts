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

export type InsightTab = (typeof INSIGHT_TABS)[number]["key"];

export function parseTab(value: string | null): InsightTab {
	return INSIGHT_TABS.find((tab) => tab.key === value)?.key ?? "oppmote";
}

export function useInsightParams() {
	const search = useSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const update = useCallback(
		(changes: Record<string, string | null>) => {
			const next = new URLSearchParams(search.toString());
			for (const [key, value] of Object.entries(changes)) {
				if (value === null || value === "") next.delete(key);
				else next.set(key, value);
			}
			const query = next.toString();
			router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
		},
		[search, router, pathname],
	);
	const hrefWith = useCallback(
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
	return { get: (key: string) => search.get(key), update, hrefWith };
}

const PHONE_QUERY = "(max-width: 760px)";

export function useIsPhone() {
	const [phone, setPhone] = useState(false);
	useEffect(() => {
		const query = window.matchMedia(PHONE_QUERY);
		setPhone(query.matches);
		const listener = (event: MediaQueryListEvent) => setPhone(event.matches);
		query.addEventListener("change", listener);
		return () => query.removeEventListener("change", listener);
	}, []);
	return phone;
}
