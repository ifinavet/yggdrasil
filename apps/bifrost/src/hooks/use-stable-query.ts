"use client";

import { useQuery } from "convex/react";
import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import { useState } from "react";

export function getLatestResult<T>(previousResult: T | undefined, currentResult: T | undefined) {
	return currentResult === undefined ? previousResult : currentResult;
}

export function useStableQuery<Query extends FunctionReference<"query">>(
	query: Query,
	args: FunctionArgs<Query>,
): FunctionReturnType<Query> | undefined {
	const result = useQuery(query, args);
	const [previousResult, setPreviousResult] = useState<FunctionReturnType<Query> | undefined>(
		result,
	);
	if (result !== undefined && result !== previousResult) setPreviousResult(result);
	return getLatestResult(previousResult, result);
}
