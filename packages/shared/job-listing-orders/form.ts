import { z } from "zod";
import { billingAddressChoice, requireBillingAddress } from "../companies/billing-address";
import { JOB_LISTING_MAX_ACTIVE_MONTHS, jobListingLatestDeadline } from "../time/job-listing";
import { isIsoDate, osloDateTimeToEpoch, osloToday } from "../time/semester";
import { email, optionalText, orgNumber, text } from "../validation";
import type { JobListingOrderSettings } from "./settings";

export const MAX_LISTINGS_PER_ORDER = 10;
export const REJECTION_MAX_LENGTH = 1000;
const RICH_TEXT_MAX_LENGTH = 20_000;

export function richTextIsEmpty(html: string): boolean {
	let insideTag = false;
	for (const char of html.replaceAll("&nbsp;", " ")) {
		if (char === "<") insideTag = true;
		else if (char === ">" && insideTag) insideTag = false;
		else if (!insideTag && char.trim()) return false;
	}
	return true;
}

function richText(message: string) {
	return z
		.string({ error: message })
		.max(RICH_TEXT_MAX_LENGTH, "Teksten er for lang.")
		.refine((html) => !richTextIsEmpty(html), message);
}

export const orderContactSchema = z.object({
	name: text(100, "Skriv navnet til kontaktpersonen."),
	email: email("Skriv en gyldig e-postadresse."),
	phone: z
		.string()
		.trim()
		.regex(/^(\+?[\d ]{8,20})?$/, "Skriv et gyldig telefonnummer.")
		.optional(),
});

export const orderBillingSchema = z
	.object({ ...billingAddressChoice, reference: text(100, "Skriv en referanseperson.") })
	.superRefine(requireBillingAddress);

export const companyChangesSchema = z
	.object({
		displayName: text(100, "Skriv bedriftens navn.").optional(),
		description: richText("Skriv en beskrivelse av bedriften.").optional(),
		logo: z.string().min(1).optional(),
	})
	.refine(
		(changes) => changes.displayName ?? changes.description ?? changes.logo,
		"Endre minst ett felt, eller svar ja.",
	);

export type CompanyChanges = z.infer<typeof companyChangesSchema>;

export const newCompanySchema = z.object({
	displayName: text(100, "Skriv bedriftens navn."),
	description: richText("Skriv en beskrivelse av bedriften."),
	logo: z.string({ error: "Last opp en logo." }).min(1, "Last opp en logo."),
});

export type NewCompany = z.infer<typeof newCompanySchema>;

const orderCompanySchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("existing"), companyId: z.string().min(1, "Velg bedriften.") }),
	newCompanySchema.extend({
		kind: z.literal("new"),
		orgNumber: orgNumber("Velg bedriften."),
	}),
]);

export function orderDeadlineSchema(today: string) {
	const latest = osloToday(jobListingLatestDeadline(osloDateTimeToEpoch(today, "00:00")));
	return z
		.string({ error: "Velg en søknadsfrist." })
		.refine(isIsoDate, "Velg en søknadsfrist.")
		.refine((date) => date >= today, "Søknadsfristen har passert.")
		.refine(
			(date) => date <= latest,
			`Søknadsfristen kan ikke være mer enn ${JOB_LISTING_MAX_ACTIVE_MONTHS} måneder frem i tid.`,
		);
}

export function orderListingSchema(settings: JobListingOrderSettings, today: string) {
	return z.object({
		title: text(settings.titleMaxLength, `Tittelen kan ha høyst ${settings.titleMaxLength} tegn.`),
		teaser: text(
			settings.teaserMaxLength,
			`Introen kan ha høyst ${settings.teaserMaxLength} tegn.`,
		),
		description: richText("Beskriv stillingen."),
		applicationUrl: z.url({
			protocol: /^https?$/,
			error: "Skriv en gyldig lenke som starter med https://.",
		}),
		deadline: orderDeadlineSchema(today),
		type: z.string().refine((type) => settings.jobTypes.includes(type), "Velg ansettelsesform."),
	});
}

export type OrderListing = z.infer<ReturnType<typeof orderListingSchema>>;

export const LISTING_FIELD_LABELS = {
	title: "Tittel",
	teaser: "Intro",
	description: "Beskrivelse",
	applicationUrl: "Søknadslenke",
	deadline: "Søknadsfrist",
	type: "Ansettelsesform",
} as const satisfies Record<keyof OrderListing, string>;

export function jobListingOrderSchema(settings: JobListingOrderSettings, today: string) {
	return z.object({
		company: orderCompanySchema,
		companyChanges: companyChangesSchema.optional(),
		productId: z.string().min(1, "Velg en pakke."),
		startup: z.boolean(),
		listings: z
			.array(orderListingSchema(settings, today))
			.min(1, "Legg til minst én annonse.")
			.max(MAX_LISTINGS_PER_ORDER, `Bestill høyst ${MAX_LISTINGS_PER_ORDER} annonser om gangen.`),
		contact: orderContactSchema,
		billing: orderBillingSchema,
		ehfInvoice: z.boolean().default(false),
		note: optionalText(1000, "Tilleggsinformasjonen kan ha høyst 1000 tegn."),
		confirmAmount: z.literal(true, { error: "Bekreft bestillingen og beløpet." }),
	});
}

export type JobListingOrderForm = z.infer<ReturnType<typeof jobListingOrderSchema>>;
