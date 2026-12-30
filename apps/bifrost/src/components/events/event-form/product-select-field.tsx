"use client";

import { api } from "@workspace/backend/convex/api";
import { formatProductPrice, isEventProduct } from "@workspace/shared/products";
import { type FormField, SelectField } from "@workspace/ui/components/form-fields";
import { useQuery } from "convex/react";

type CurrentProduct = { productId: string; name: string };

export default function ProductSelectField({
	field,
	currentProduct,
}: Readonly<{
	field: FormField<string | undefined, string>;
	currentProduct?: CurrentProduct;
}>) {
	const products = useQuery(api.products.queries.listActive);
	const labels = new Map(
		(products ?? [])
			.filter(isEventProduct)
			.map((product) => [
				product._id as string,
				`${product.name} (${formatProductPrice(product)})`,
			]),
	);
	const options = [...labels.keys()];
	if (currentProduct && !labels.has(currentProduct.productId)) {
		labels.set(currentProduct.productId, currentProduct.name);
		options.unshift(currentProduct.productId);
	}

	return (
		<SelectField
			field={field}
			label="Produkt"
			options={options}
			optionLabel={(productId) => labels.get(productId)}
			placeholder="Velg produkt"
			className="md:w-96"
		/>
	);
}
