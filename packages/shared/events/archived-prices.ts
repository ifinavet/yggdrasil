import { z } from "zod";
import { convertOreToKroner, MAX_PRICE_ORE } from "../products";
import { archiveKey } from "./archive";

const FILE_MESSAGE = "Filen har ikke en liste med priser.";
const ROW_MESSAGE = "En rad i filen mangler arrangement eller produkt.";
const PRICE_MESSAGE = "En pris i filen er ugyldig.";

const archivedPriceSchema = z.object(
	{
		eventKey: z.string(ROW_MESSAGE).trim().min(1, ROW_MESSAGE).pipe(archiveKey),
		product: z.string(ROW_MESSAGE).trim().min(1, ROW_MESSAGE).max(200, ROW_MESSAGE),
		priceKroner: z
			.number(PRICE_MESSAGE)
			.int(PRICE_MESSAGE)
			.nonnegative(PRICE_MESSAGE)
			.max(convertOreToKroner(MAX_PRICE_ORE), PRICE_MESSAGE),
		guessed: z.boolean(PRICE_MESSAGE).optional(),
	},
	ROW_MESSAGE,
);

export const priceArchiveSchema = z
	.object(
		{ prices: z.array(archivedPriceSchema, FILE_MESSAGE).max(1000, "Filen har over 1000 priser.") },
		FILE_MESSAGE,
	)
	.refine(({ prices }) => new Set(prices.map(({ eventKey }) => eventKey)).size === prices.length, {
		message: "Samme arrangement står flere ganger i filen.",
	});

export type ArchivedPrice = z.infer<typeof archivedPriceSchema>;
