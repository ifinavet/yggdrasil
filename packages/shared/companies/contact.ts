import { z } from "zod";
import { buildEmailSchema, buildTextSchema } from "../validation";

export const companyContactSchema = z
	.object({
		name: buildTextSchema(100, "Skriv navnet til kontaktpersonen."),
		email: z
			.string()
			.trim()
			.toLowerCase()
			.pipe(z.literal("").or(buildEmailSchema("Skriv en gyldig e-postadresse."))),
		phone: z
			.string()
			.trim()
			.regex(/^(\+?[\d ]{8,20})?$/, "Skriv et gyldig telefonnummer."),
	})
	.refine((contact) => contact.email || contact.phone, {
		path: ["email"],
		message: "Fyll ut e-post eller telefon.",
	});
