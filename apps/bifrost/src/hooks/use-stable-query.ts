"use client";

import { useQuery } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useState } from "react";

export function getLatestResult<T>(stored: T | undefined, next: T | undefined) {
	return next === undefined ? stored : next;
}

export function useStableQuery<Query extends FunctionReference<"query">>(
	query: Query,
	args: FunctionArgs<Query>,
): FunctionReturnType<Query> | undefined {
	const result = useQuery(query, args);
	const [stored, setStored] = useState<FunctionReturnType<Query> | undefined>(result);
	if (result !== undefined && result !== stored) setStored(result);
	return getLatestResult(stored, result);
}
