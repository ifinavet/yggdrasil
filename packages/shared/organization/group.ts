import { z } from "zod";
import { NAVET_EMAIL_DOMAIN } from "../constants/contact";
import { buildNormalizedEmailSchema, getEmailDomain } from "../iam";

export const groupSchema = z.object({
	name: z
		.string()
		.trim()
		.min(1, "Skriv et gyldig gruppenavn.")
		.max(100, "Skriv et gyldig gruppenavn."),
	description: z.string().trim().max(2000, "Beskrivelsen er for lang."),
	email: z
		.string()
		.trim()
		.pipe(
			z
				.literal("")
				.or(
					buildNormalizedEmailSchema().refine(
						(email) => getEmailDomain(email) === NAVET_EMAIL_DOMAIN,
						`Adressen må slutte på @${NAVET_EMAIL_DOMAIN}.`,
					),
				),
		),
});

export type GroupValues = z.infer<typeof groupSchema>;
