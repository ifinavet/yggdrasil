"use client";

import { useConvex } from "convex/react";
import type { FunctionReference } from "convex/server";
import { useEffect } from "react";

type ArglessQuery = FunctionReference<"query", "public", Record<string, never>>;

export const LINGER_MS = 5 * 60 * 1000;

export function useLingeringQueries(queries: readonly ArglessQuery[]) {
	const convex = useConvex();

	useEffect(() => {
		const releases = queries.map((query) => convex.watchQuery(query, {}).onUpdate(() => {}));
		return () => {
			setTimeout(() => {
				for (const release of releases) release();
			}, LINGER_MS);
		};
	}, [convex, queries]);
}
