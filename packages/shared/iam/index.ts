import { z } from "zod";

import { buildAsciiSlug } from "../utils/slug";

export function normalizeEmail(email: string) {
	return email.trim().toLowerCase();
}

export function getEmailDomain(email: string) {
	return normalizeEmail(email).split("@")[1] ?? "";
}

export function isUioEmail(email: string) {
	const domain = getEmailDomain(email);
	return domain === "uio.no" || domain.endsWith(".uio.no");
}

export function suggestWorkspaceEmail(firstName: string, lastName: string, domain: string) {
	const local = [buildAsciiSlug(firstName, "."), buildAsciiSlug(lastName, ".")]
		.filter(Boolean)
		.join(".");
	return local ? `${local}@${domain}` : "";
}

const buildNameSchema = (message: string) => z.string().trim().min(1, message).max(100, message);

export const buildNormalizedEmailSchema = (message = "Skriv en gyldig e-postadresse.") =>
	z.string().trim().toLowerCase().pipe(z.email(message));

export const uioEmailSchema = buildNormalizedEmailSchema().refine(
	isUioEmail,
	"Bruk UiO-adressen, den som slutter på uio.no.",
);

export function buildOnboardingSchema(domain: string | null) {
	return z.object({
		firstName: buildNameSchema("Skriv fornavnet."),
		lastName: buildNameSchema("Skriv etternavnet."),
		uioEmail: uioEmailSchema,
		workspaceEmail: buildNormalizedEmailSchema().refine(
			(email) => domain === null || getEmailDomain(email) === domain,
			domain ? `Adressen må slutte på @${domain}.` : "Skriv en gyldig e-postadresse.",
		),
		group: z.string().trim().min(1, "Velg en gruppe."),
	});
}

export type OnboardingInput = z.input<ReturnType<typeof buildOnboardingSchema>>;
