import { z } from "zod";
import { billingAddressChoice, requireBillingAddress } from "../companies/billing-address";
import { getLatestListingDeadline, JOB_LISTING_MAX_ACTIVE_MONTHS } from "../time/job-listing";
import { convertOsloDateTime, getOsloDay, isIsoDate } from "../time/semester";
import {
	buildEmailSchema,
	buildOptionalTextSchema,
	buildOrgNumberSchema,
	buildTextSchema,
} from "../validation";
import type { JobListingOrderSettings } from "./settings";

export const MAX_LISTINGS_PER_ORDER = 10;
export const REJECTION_MAX_LENGTH = 1000;
const RICH_TEXT_MAX_LENGTH = 20_000;

export function isRichTextEmpty(html: string): boolean {
	let insideTag = false;
	for (const char of html.replaceAll("&nbsp;", " ")) {
		if (char === "<") insideTag = true;
		else if (char === ">" && insideTag) insideTag = false;
		else if (!insideTag && char.trim()) return false;
	}
	return true;
}

function buildRichTextSchema(message: string) {
	return z
		.string({ error: message })
		.max(RICH_TEXT_MAX_LENGTH, "Teksten er for lang.")
		.refine((html) => !isRichTextEmpty(html), message);
}

export const orderContactSchema = z.object({
	name: buildTextSchema(100, "Skriv navnet til kontaktpersonen."),
	email: buildEmailSchema("Skriv en gyldig e-postadresse."),
	phone: z
		.string()
		.trim()
		.regex(/^(\+?[\d ]{8,20})?$/, "Skriv et gyldig telefonnummer.")
		.optional(),
});

export const orderBillingSchema = z
	.object({ ...billingAddressChoice, reference: buildTextSchema(100, "Skriv en referanseperson.") })
	.superRefine(requireBillingAddress);

export const companyChangesSchema = z
	.object({
		displayName: buildTextSchema(100, "Skriv bedriftens navn.").optional(),
		description: buildRichTextSchema("Skriv en beskrivelse av bedriften.").optional(),
		logo: z.string().min(1).optional(),
	})
	.refine(
		(changes) => changes.displayName ?? changes.description ?? changes.logo,
		"Endre minst ett felt, eller svar ja.",
	);

export type CompanyChanges = z.infer<typeof companyChangesSchema>;

export const newCompanySchema = z.object({
	displayName: buildTextSchema(100, "Skriv bedriftens navn."),
	description: buildRichTextSchema("Skriv en beskrivelse av bedriften."),
	logo: z.string({ error: "Last opp en logo." }).min(1, "Last opp en logo."),
});

export type NewCompany = z.infer<typeof newCompanySchema>;

const orderCompanySchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("existing"), companyId: z.string().min(1, "Velg bedriften.") }),
	newCompanySchema.extend({
		kind: z.literal("new"),
		orgNumber: buildOrgNumberSchema("Velg bedriften."),
	}),
]);

export function buildOrderDeadlineSchema(today: string) {
	const latest = getOsloDay(getLatestListingDeadline(convertOsloDateTime(today, "00:00")));
	return z
		.string({ error: "Velg en søknadsfrist." })
		.refine(isIsoDate, "Velg en søknadsfrist.")
		.refine((date) => date >= today, "Søknadsfristen har passert.")
		.refine(
			(date) => date <= latest,
			`Søknadsfristen kan ikke være mer enn ${JOB_LISTING_MAX_ACTIVE_MONTHS} måneder frem i tid.`,
		);
}

export function buildOrderListingSchema(settings: JobListingOrderSettings, today: string) {
	return z.object({
		title: buildTextSchema(
			settings.titleMaxLength,
			`Tittelen kan ha høyst ${settings.titleMaxLength} tegn.`,
		),
		teaser: buildTextSchema(
			settings.teaserMaxLength,
			`Introen kan ha høyst ${settings.teaserMaxLength} tegn.`,
		),
		description: buildRichTextSchema("Beskriv stillingen."),
		applicationUrl: z.url({
			protocol: /^https?$/,
			error: "Skriv en gyldig lenke som starter med https://.",
		}),
		deadline: buildOrderDeadlineSchema(today),
		type: z.string().refine((type) => settings.jobTypes.includes(type), "Velg ansettelsesform."),
	});
}

export type OrderListing = z.infer<ReturnType<typeof buildOrderListingSchema>>;

export const LISTING_FIELD_LABELS = {
	title: "Tittel",
	teaser: "Intro",
	description: "Beskrivelse",
	applicationUrl: "Søknadslenke",
	deadline: "Søknadsfrist",
	type: "Ansettelsesform",
} as const satisfies Record<keyof OrderListing, string>;

export function buildJobListingOrderSchema(settings: JobListingOrderSettings, today: string) {
	return z.object({
		company: orderCompanySchema,
		companyChanges: companyChangesSchema.optional(),
		productId: z.string().min(1, "Velg en pakke."),
		startup: z.boolean(),
		listings: z
			.array(buildOrderListingSchema(settings, today))
			.min(1, "Legg til minst én annonse.")
			.max(MAX_LISTINGS_PER_ORDER, `Bestill høyst ${MAX_LISTINGS_PER_ORDER} annonser om gangen.`),
		contact: orderContactSchema,
		billing: orderBillingSchema,
		ehfInvoice: z.boolean().default(false),
		note: buildOptionalTextSchema(1000, "Tilleggsinformasjonen kan ha høyst 1000 tegn."),
		confirmAmount: z.literal(true, { error: "Bekreft bestillingen og beløpet." }),
	});
}

export type JobListingOrderForm = z.infer<ReturnType<typeof buildJobListingOrderSchema>>;
