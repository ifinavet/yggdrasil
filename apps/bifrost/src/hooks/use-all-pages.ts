"use client";

import {
	type PaginatedQueryArgs,
	type PaginatedQueryReference,
	usePaginatedQuery,
} from "convex/react";
import { useEffect } from "react";

export function useAllPages<Query extends PaginatedQueryReference>(
	query: Query,
	args: PaginatedQueryArgs<Query> | "skip",
	pageSize = 50,
) {
	const { results, status, loadMore } = usePaginatedQuery(query, args, {
		initialNumItems: pageSize,
	});
	useEffect(() => {
		if (status === "CanLoadMore") loadMore(pageSize);
	}, [status, loadMore, pageSize]);
	return { results, isComplete: status === "Exhausted" };
}
