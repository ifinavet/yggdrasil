import { tierTotalOre, type VolumeTier } from "../products/money";

export type ListingProduct = Readonly<{
	volumeTiers?: readonly VolumeTier[];
	startupPriceOre?: number;
}>;

export function orderPriceOre(product: ListingProduct, quantity: number, startup: boolean): number {
	if (!product.volumeTiers?.length)
		throw new Error("Pakken mangler pris. Kontakt oss før du bestiller.");
	if (startup && product.startupPriceOre !== undefined) return product.startupPriceOre * quantity;
	return tierTotalOre(product.volumeTiers, quantity);
}
