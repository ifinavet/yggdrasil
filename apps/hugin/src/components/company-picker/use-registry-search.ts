"use client";

import { api } from "@workspace/backend/convex/api";
import { useAction } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useRef, useState } from "react";
import { formatCompanyError } from "@/lib/company-error-message";

export type RegistryHit = FunctionReturnType<
	typeof api.semesterPlanning.registry.actions.searchCompanies
>[number];

const DEBOUNCE_MS = 300;
export const MIN_QUERY_LENGTH = 2;

export type SearchState =
	| { status: "idle" }
	| { status: "searching" }
	| { status: "done"; hits: RegistryHit[] }
	| { status: "error"; message: string };

export function useRegistrySearch(query: string): { search: SearchState; retry: () => void } {
	const searchCompanies = useAction(api.semesterPlanning.registry.actions.searchCompanies);
	const [search, setSearch] = useState<SearchState>({ status: "idle" });
	const [retryCount, setRetryCount] = useState(0);
	const latestRequestId = useRef(0);

	useEffect(() => {
		const request = ++latestRequestId.current;
		if (query.length < MIN_QUERY_LENGTH) {
			setSearch({ status: "idle" });
			return;
		}

		setSearch({ status: "searching" });
		const runSearch = async () => {
			try {
				const hits = await searchCompanies({ query });
				if (request === latestRequestId.current) setSearch({ status: "done", hits });
			} catch (error) {
				if (request === latestRequestId.current) {
					setSearch({ status: "error", message: formatCompanyError(error) });
				}
			}
		};

		const timer = window.setTimeout(() => void runSearch(), DEBOUNCE_MS);

		return () => window.clearTimeout(timer);
	}, [query, searchCompanies, retryCount]);

	return { search, retry: () => setRetryCount((count) => count + 1) };
}
