import {
	convertKronerToOre,
	convertOreToKroner,
	DEFAULT_VAT_RATE,
	type ProductCategory,
	type ProductInput,
	productInputSchema,
	type VolumeTier,
} from "@workspace/shared/products";

export type TierFormValues = { key: string; quantity: string; totalPrice: string };

export function buildEmptyTierValues(): TierFormValues {
	return { key: crypto.randomUUID(), quantity: "", totalPrice: "" };
}

export type ProductFormValues = {
	name: string;
	shortDescription: string;
	longDescription: string;
	category: ProductCategory;
	unitPrice: string;
	vatRate: string;
	volumeTiers: TierFormValues[];
	startupPrice: string;
	maxStudents: string;
};

type FormField = keyof ProductFormValues;

const FORM_FIELD_BY_INPUT_FIELD: Record<keyof ProductInput, FormField> = {
	name: "name",
	shortDescription: "shortDescription",
	longDescription: "longDescription",
	category: "category",
	unitPriceOre: "unitPrice",
	vatRate: "vatRate",
	volumeTiers: "volumeTiers",
	startupPriceOre: "startupPrice",
	maxStudents: "maxStudents",
};

export const emptyProductFormValues: ProductFormValues = {
	name: "",
	shortDescription: "",
	longDescription: "",
	category: "event",
	unitPrice: "",
	vatRate: String(DEFAULT_VAT_RATE),
	volumeTiers: [],
	startupPrice: "",
	maxStudents: "",
};

function parseDecimal(value: string): number | undefined {
	const normalized = value.replace(/\s/g, "").replace(",", ".");
	return normalized === "" ? undefined : Number(normalized);
}

function parseKronerInput(value: string): number | undefined {
	const kroner = parseDecimal(value);
	return kroner === undefined ? undefined : convertKronerToOre(kroner);
}

function formatKronerInput(ore: number | undefined): string {
	return ore === undefined ? "" : String(convertOreToKroner(ore));
}

const isAmount = (value: number | undefined): value is number =>
	value !== undefined && Number.isFinite(value);

export function calculateGrossOre(values: Pick<ProductFormValues, "unitPrice" | "vatRate">) {
	const priceOre = parseKronerInput(values.unitPrice);
	const vatRate = parseDecimal(values.vatRate);
	if (!isAmount(priceOre) || !isAmount(vatRate)) return undefined;
	return Math.round(priceOre * (1 + vatRate / 100));
}

export function calculateListingOre(tier: Pick<TierFormValues, "quantity" | "totalPrice">) {
	const quantity = parseDecimal(tier.quantity);
	const totalOre = parseKronerInput(tier.totalPrice);
	if (!isAmount(quantity) || !isAmount(totalOre) || quantity <= 0) return undefined;
	return Math.round(totalOre / quantity);
}

export function formatSalesNote(soldCount: number, semesterLabel: string, priceLabel: string) {
	if (soldCount === 0) return null;
	const sold =
		soldCount === 1
			? `arrangementet som allerede er solgt i ${semesterLabel} beholder`
			: `de ${soldCount} arrangementene som allerede er solgt i ${semesterLabel} beholder`;
	return `En ny pris gjelder bare nye salg: ${sold} ${priceLabel}.`;
}

export function toProductInput(values: ProductFormValues): ProductInput {
	const isJobListing = values.category === "job_listing";
	return {
		name: values.name,
		shortDescription: values.shortDescription,
		longDescription: values.longDescription,
		category: values.category,
		unitPriceOre: parseKronerInput(values.unitPrice),
		vatRate: parseDecimal(values.vatRate) ?? Number.NaN,
		volumeTiers:
			isJobListing && values.volumeTiers.length > 0
				? values.volumeTiers.map((tier) => ({
						quantity: parseDecimal(tier.quantity) ?? Number.NaN,
						totalPriceOre: parseKronerInput(tier.totalPrice) ?? Number.NaN,
					}))
				: undefined,
		startupPriceOre: isJobListing ? parseKronerInput(values.startupPrice) : undefined,
		maxStudents: parseDecimal(values.maxStudents),
	};
}

export function toProductFormValues(product: {
	name: string;
	shortDescription: string;
	longDescription: string;
	category: ProductCategory;
	unitPriceOre?: number;
	vatRate: number;
	volumeTiers?: VolumeTier[];
	startupPriceOre?: number;
	maxStudents?: number;
}): ProductFormValues {
	return {
		name: product.name,
		shortDescription: product.shortDescription,
		longDescription: product.longDescription,
		category: product.category,
		unitPrice: formatKronerInput(product.unitPriceOre),
		vatRate: String(product.vatRate),
		volumeTiers: (product.volumeTiers ?? []).map((tier) => ({
			key: crypto.randomUUID(),
			quantity: String(tier.quantity),
			totalPrice: formatKronerInput(tier.totalPriceOre),
		})),
		startupPrice: formatKronerInput(product.startupPriceOre),
		maxStudents: product.maxStudents === undefined ? "" : String(product.maxStudents),
	};
}

export function validateProductForm(values: ProductFormValues) {
	const result = productInputSchema.safeParse(toProductInput(values));
	if (result.success) return undefined;

	const fields: Partial<Record<FormField, string>> = {};
	for (const issue of result.error.issues) {
		const field = FORM_FIELD_BY_INPUT_FIELD[issue.path[0] as keyof ProductInput];
		fields[field] ??= issue.message;
	}
	return { fields };
}
