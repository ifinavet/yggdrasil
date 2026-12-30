"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { formatProductPrice } from "@workspace/shared/products";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { ProductStatusBadge } from "@workspace/ui/components/products/product-badges";
import { SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet";
import { focusPanel } from "@workspace/ui/lib/focus-panel";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { ArrowDownUp, Plus, Tags } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MoveButtons } from "@/components/common/move-buttons";
import { moveItem } from "@/lib/move-item";
import { notifyProductMutation } from "../products/notify-product-mutation";
import { ProductIcon } from "../products/product-icon";
import { FINANCE_ROUTES } from "./finance-routes";

type Product = Doc<"products">;

function ProductPrice({ product }: Readonly<{ product: Product }>) {
	if (!product.active) return <ProductStatusBadge active={false} />;
	const isPriced = product.unitPriceOre !== undefined || Boolean(product.volumeTiers?.length);
	return (
		<span
			className={cn("text-sm tabular-nums", isPriced ? "font-medium" : "text-muted-foreground")}
		>
			{formatProductPrice(product)}
		</span>
	);
}

function ProductRows({
	products,
	colors,
	isSorting,
}: Readonly<{
	products: readonly Product[];
	colors: ReadonlyMap<string, string>;
	isSorting: boolean;
}>) {
	const reorder = useMutation(api.products.mutations.reorder);
	const [isSaving, setIsSaving] = useState(false);
	const move = async (index: number, offset: number) => {
		setIsSaving(true);
		await notifyProductMutation(
			reorder({
				ids: moveItem(
					products.map((product) => product._id),
					index,
					offset,
				),
			}),
			"Rekkefølgen er lagret.",
			"Kunne ikke endre rekkefølgen.",
		);
		setIsSaving(false);
	};

	return (
		<ul className="divide-y">
			{products.map((product, index) => (
				<li
					key={product._id}
					className="relative flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-muted/50"
				>
					<ProductIcon category={product.category} color={colors.get(product.name)} />
					<Link
						href={FINANCE_ROUTES.product(product._id)}
						className={cn(
							"min-w-0 flex-1 text-sm font-medium wrap-anywhere after:absolute after:inset-0",
							!product.active && "text-muted-foreground",
						)}
					>
						{product.name}
					</Link>
					{isSorting ? (
						<div className="relative z-10">
							<MoveButtons
								name={product.name}
								isFirst={index === 0}
								isLast={index === products.length - 1}
								disabled={isSaving}
								onMove={(offset) => void move(index, offset)}
							/>
						</div>
					) : (
						<ProductPrice product={product} />
					)}
				</li>
			))}
		</ul>
	);
}

export function PriceList({
	products,
	colors,
}: Readonly<{
	products: readonly Product[] | undefined;
	colors: ReadonlyMap<string, string>;
}>) {
	const setup = useMutation(api.products.mutations.setup);
	const [isSorting, setIsSorting] = useState(false);
	const isEmpty = products?.length === 0;

	useEffect(() => {
		if (isEmpty) void setup({});
	}, [isEmpty, setup]);

	return (
		<SheetContent
			closeLabel="Lukk"
			aria-describedby={undefined}
			className="w-full gap-0 outline-none sm:max-w-md"
			onOpenAutoFocus={focusPanel}
		>
			<SheetHeader className="flex-row items-center border-b py-2 pr-14">
				<SheetTitle className="flex-1">Prisliste</SheetTitle>
				<ActionButton
					hint={isSorting ? "Vis priser" : "Endre rekkefølge"}
					aria-label="Endre rekkefølge"
					aria-pressed={isSorting}
					variant={isSorting ? "secondary" : "ghost"}
					size="icon"
					onClick={() => setIsSorting(!isSorting)}
				>
					<ArrowDownUp aria-hidden />
				</ActionButton>
			</SheetHeader>
			<div className="min-h-0 flex-1 overflow-y-auto">
				{products ? (
					<ProductRows products={products} colors={colors} isSorting={isSorting} />
				) : (
					<LoadingRegion label="Laster prislisten" className="p-4">
						<ListSkeleton rows={6} />
					</LoadingRegion>
				)}
			</div>
			<SheetFooter className="border-t sm:flex-row-reverse sm:justify-start">
				<Button asChild>
					<Link href={FINANCE_ROUTES.newProduct}>
						<Plus aria-hidden />
						Nytt produkt
					</Link>
				</Button>
				<Button asChild variant="outline">
					<Link href={FINANCE_ROUTES.eventTagging}>
						<Tags aria-hidden />
						Merk arrangementer
					</Link>
				</Button>
			</SheetFooter>
		</SheetContent>
	);
}
