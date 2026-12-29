"use client";

import { api } from "@workspace/backend/convex/api";
import { matchRowProduct } from "@workspace/shared/products";
import { useQuery } from "convex/react";

export function useEventProducts() {
	return useQuery(api.products.queries.listEvent) ?? [];
}

export function ProductName({ row }: Readonly<{ row: { productId?: string } }>) {
	return matchRowProduct(useEventProducts(), row)?.name;
}
