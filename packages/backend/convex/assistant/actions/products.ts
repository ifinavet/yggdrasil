import {
	convertKronerToOre,
	formatNokFromOre,
	PRODUCT_CATEGORY_LABELS,
	productInputSchema,
} from "@workspace/shared/products";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { isAdmin } from "../../auth/accessRights";
import { type Action, buildTextInput, defineAction, getChange, listValues } from "./define";
import { findProduct } from "./targets";

const { mutations } = api.products;

const { shape } = productInputSchema;
const priceInput = z.number().min(0).describe("Pris i kroner uten mva.");
const productInput = buildTextInput(200).describe("Navnet på produktet. Se get_products.");
const productFields = {
	name: shape.name,
	price: priceInput,
	startupPrice: priceInput.describe("Pris i kroner uten mva for oppstartsbedrifter."),
	vatRate: shape.vatRate.describe("Mva i prosent."),
	maxStudents: shape.maxStudents.unwrap().describe("Flest studenter som kan være med."),
	shortDescription: shape.shortDescription.min(1),
	longDescription: shape.longDescription.min(1),
};

type ProductEdits = Partial<{
	[Field in keyof typeof productFields]: z.output<(typeof productFields)[Field]>;
}>;

const getProductPath = ({ _id }: Doc<"products">) => `/finance/products/${_id}`;
const formatPrice = (ore?: number) => (ore === undefined ? undefined : formatNokFromOre(ore));
const formatCount = (count?: number) => count?.toString();

const convertPrices = ({ price, startupPrice, ...fields }: ProductEdits) => ({
	...fields,
	...(price === undefined ? {} : { unitPriceOre: convertKronerToOre(price) }),
	...(startupPrice === undefined ? {} : { startupPriceOre: convertKronerToOre(startupPrice) }),
});

export const create: Action = defineAction({
	description:
		"Opprett et produkt som bedrifter kan bestille. Produkter for stillingsannonser har pakkepriser og må opprettes i Bifrost.",
	input: z.object({
		...productFields,
		category: z.enum(["event", "external_event", "other"]),
		startupPrice: productFields.startupPrice.optional(),
		vatRate: productFields.vatRate.default(25),
		maxStudents: productFields.maxStudents.optional(),
		shortDescription: productFields.shortDescription.optional(),
		longDescription: productFields.longDescription.optional(),
	}),
	isAllowed: isAdmin,
	plan: (ctx, { category, ...input }) => {
		const { name, vatRate, shortDescription = "", longDescription = "", ...fields } = input;
		const product = { ...convertPrices(fields), name, vatRate, shortDescription, longDescription };
		return {
			title: "Nytt produkt",
			changes: listValues({
				Navn: name,
				Kategori: PRODUCT_CATEGORY_LABELS[category],
				Pris: formatPrice(product.unitPriceOre),
				"Pris for oppstartsbedrifter": formatPrice(product.startupPriceOre),
				Mva: `${vatRate} %`,
				"Maks antall studenter": formatCount(product.maxStudents),
				"Kort beskrivelse": shortDescription,
				"Lang beskrivelse": longDescription,
			}),
			path: "/finance?panel=prices",
			save: () => ctx.runMutation(mutations.create, { ...product, category }),
		};
	},
});

export const update: Action = defineAction({
	description:
		"Endre navn, pris eller beskrivelse på et produkt. Ta bare med det som skal endres. Pakkeprisene for stillingsannonser endres i Bifrost.",
	input: z.object({ product: productInput, ...z.object(productFields).partial().shape }),
	isAllowed: isAdmin,
	plan: async (ctx, { product: productName, ...edits }) => {
		const product = await findProduct(ctx, productName);
		const { _id, _creationTime, sortOrder, active, ...currentFields } = product;
		const fields = { ...currentFields, ...convertPrices(edits) };
		return {
			title: `Endre ${product.name}`,
			changes: [
				...getChange("Navn", product.name, fields.name),
				...getChange("Pris", formatPrice(product.unitPriceOre), formatPrice(fields.unitPriceOre)),
				...getChange(
					"Pris for oppstartsbedrifter",
					formatPrice(product.startupPriceOre),
					formatPrice(fields.startupPriceOre),
				),
				...getChange("Mva", `${product.vatRate} %`, `${fields.vatRate} %`),
				...getChange(
					"Maks antall studenter",
					formatCount(product.maxStudents),
					formatCount(fields.maxStudents),
				),
				...getChange("Kort beskrivelse", product.shortDescription, fields.shortDescription),
				...getChange("Lang beskrivelse", product.longDescription, fields.longDescription),
			],
			path: getProductPath(product),
			save: () => ctx.runMutation(mutations.update, { id: _id, ...fields }),
		};
	},
});

export const setActive: Action = defineAction({
	description:
		"Arkiver et produkt så ingen kan bestille det, eller ta det i bruk igjen. Produkter slettes aldri.",
	input: z.object({ product: productInput, isActive: z.boolean() }),
	isAllowed: isAdmin,
	plan: async (ctx, { isActive, ...input }) => {
		const product = await findProduct(ctx, input.product);
		return {
			title: isActive ? "Ta produkt i bruk igjen" : "Arkiver produkt",
			changes: product.active === isActive ? [] : [{ label: "Produkt", to: product.name }],
			path: getProductPath(product),
			save: () => ctx.runMutation(mutations.setActive, { id: product._id, active: isActive }),
		};
	},
});
