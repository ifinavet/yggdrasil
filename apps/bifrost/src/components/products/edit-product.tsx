"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import {
	formatNokFromOre,
	listCountedSales,
	listStatsWindow,
	summarizeProductSales,
} from "@workspace/shared/products";
import { formatSemesterLabel } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { ProductStatusBadge } from "@workspace/ui/components/products/product-badges";
import { Switch } from "@workspace/ui/components/switch";
import { useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { runProductMutation } from "./notify-product-mutation";
import ProductForm from "./product-form";
import { formatSalesNote, toProductFormValues, toProductInput } from "./product-form-values";
import { ChangesPanel, SalesPanel } from "./product-panels";
import { ProductSkeleton } from "./product-skeleton";
import { ProductsBreadcrumb } from "./products-breadcrumb";
import { getCurrentSemester } from "./semester-select";

function createPriceNote(product: Doc<"products">, semesterSalesCount: number) {
	if (product.category === "job_listing" || product.unitPriceOre === undefined) return null;
	return formatSalesNote(
		semesterSalesCount,
		formatSemesterLabel(getCurrentSemester()).toLowerCase(),
		formatNokFromOre(product.unitPriceOre),
	);
}

export function EditProduct({ id }: Readonly<{ id: Id<"products"> }>) {
	const productWithChanges = useQuery(api.products.queries.getWithChanges, { id });
	const sales = useQuery(api.products.stats.sales);
	const update = useMutation(api.products.mutations.update);
	const setActive = useMutation(api.products.mutations.setActive);
	const summary = useMemo(
		() =>
			sales &&
			summarizeProductSales(listCountedSales(sales), listStatsWindow(getCurrentSemester()), id),
		[sales, id],
	);

	if (productWithChanges === undefined) return <ProductSkeleton />;
	if (productWithChanges === null)
		return <p className="text-muted-foreground">Fant ikke produktet.</p>;
	const { product, changes } = productWithChanges;

	const toggleActive = () =>
		runProductMutation(
			setActive({ id, active: !product.active }),
			product.active ? "Produktet er arkivert." : "Produktet er gjenopprettet.",
			"Kunne ikke endre status.",
		);

	return (
		<>
			<ProductsBreadcrumb current={product.name} />
			<ProductForm
				key={product._id}
				title={product.name}
				badge={<ProductStatusBadge active={product.active} />}
				actions={
					<Button type="button" variant="outline" onClick={() => void toggleActive()}>
						{product.active ? "Arkiver" : "Gjenopprett"}
					</Button>
				}
				defaultValues={toProductFormValues(product)}
				submitLabel="Lagre endringer"
				priceNote={
					summary && createPriceNote(product, summary.quantityBySemester.at(-1)?.quantity ?? 0)
				}
				statusPanel={
					<Panel>
						<PanelBody className="flex items-center gap-3">
							<Switch
								id="product-active"
								checked={product.active}
								onCheckedChange={() => void toggleActive()}
							/>
							<label htmlFor="product-active">
								<div className="font-medium">Aktiv</div>
								<div className="text-caption text-muted-foreground">
									Arkiverte produkter vises ikke på ifinavet.no og kan ikke velges på nye
									arrangementer.
								</div>
							</label>
						</PanelBody>
					</Panel>
				}
				aside={
					<>
						{summary ? (
							<SalesPanel summary={summary} isJobListing={product.category === "job_listing"} />
						) : (
							<LoadingRegion>
								<CardSkeleton lines={4} />
							</LoadingRegion>
						)}
						<ChangesPanel changes={changes} />
					</>
				}
				onSubmit={(values) =>
					runProductMutation(
						update({ id, ...toProductInput(values) }),
						"Produktet er lagret.",
						"Kunne ikke lagre produktet.",
					)
				}
			/>
		</>
	);
}
