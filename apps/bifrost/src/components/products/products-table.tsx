"use client";

import { api } from "@workspace/backend/convex/api";
import { formatProductPrice } from "@workspace/shared/products";
import { TableRowsSkeleton } from "@workspace/ui/components/loading-skeletons";
import {
	ProductCategoryBadge,
	ProductStatusBadge,
} from "@workspace/ui/components/products/product-badges";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MoveButtons } from "@/components/common/move-buttons";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { moveItem } from "@/lib/move-item";
import { notifyProductMutation } from "./notify-product-mutation";
import { PRODUCT_ROUTES } from "./product-routes";

export function ProductsTable() {
	const products = useQuery(api.products.queries.listAll, {});
	const reorder = useMutation(api.products.mutations.reorder);
	const setup = useMutation(api.products.mutations.setup);
	const [reordering, setReordering] = useState(false);
	const isEmpty = products?.length === 0;

	useEffect(() => {
		if (isEmpty) void setup({});
	}, [isEmpty, setup]);

	const ids = products?.map((product) => product._id) ?? [];
	const move = async (index: number, offset: number) => {
		setReordering(true);
		await notifyProductMutation(
			reorder({ ids: moveItem(ids, index, offset) }),
			"Rekkefølgen er lagret.",
			"Kunne ikke endre rekkefølgen.",
		);
		setReordering(false);
	};

	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead className={LIST_HEAD}>Produkt</TableHead>
					<TableHead className={LIST_HEAD}>Kategori</TableHead>
					<TableHead className={LIST_HEAD}>Pris eks. mva.</TableHead>
					<TableHead className={LIST_HEAD}>Status</TableHead>
					<TableHead className={`${LIST_HEAD} w-24`}>Rekkefølge</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{!products && <TableRowsSkeleton columns={5} cellClassName={LIST_CELL} />}
				{products?.map((product, index) => (
					<TableRow key={product._id}>
						<TableCell className={LIST_CELL}>
							<Link
								href={PRODUCT_ROUTES.detail(product._id)}
								className="font-medium hover:underline"
							>
								{product.name}
							</Link>
						</TableCell>
						<TableCell className={LIST_CELL}>
							<ProductCategoryBadge category={product.category} />
						</TableCell>
						<TableCell className={LIST_CELL}>{formatProductPrice(product)}</TableCell>
						<TableCell className={LIST_CELL}>
							<ProductStatusBadge active={product.active} />
						</TableCell>
						<TableCell className={LIST_CELL}>
							<MoveButtons
								name={product.name}
								isFirst={index === 0}
								isLast={index === products.length - 1}
								disabled={reordering}
								onMove={(offset) => void move(index, offset)}
							/>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}
