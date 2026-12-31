import { calculateTierTotalOre, type VolumeTier } from "../products/money";

export type ListingProduct = Readonly<{
	volumeTiers?: readonly VolumeTier[];
	startupPriceOre?: number;
}>;

export function calculateOrderPriceOre(
	product: ListingProduct,
	quantity: number,
	isStartup: boolean,
): number {
	if (!product.volumeTiers?.length)
		throw new Error("Pakken mangler pris. Kontakt oss før du bestiller.");
	if (isStartup && product.startupPriceOre !== undefined) return product.startupPriceOre * quantity;
	return calculateTierTotalOre(product.volumeTiers, quantity);
}
