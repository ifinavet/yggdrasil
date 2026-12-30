import { z } from "zod";
import { billingAddressChoice, requireBillingAddress } from "../companies/billing-address";
import { DEGREE_TYPES } from "../constants/degrees";
import { STUDY_PROGRAMS } from "../constants/programs";
import { companyChangesSchema, newCompanySchema } from "../job-listing-orders/form";
import { isIsoDate } from "../time";
import {
	buildEmailSchema,
	buildOptionalTextSchema,
	buildOrgNumberSchema,
	buildTextSchema,
} from "../validation";
import { APPLICATION_VENUES, ESCAPE_ANSWERS, FOOD_PURCHASERS } from "./labels";

export function getStudentCapIssue(
	product: { name: string; maxStudents?: number },
	maxStudents: number,
): string | undefined {
	if (product.maxStudents === undefined || maxStudents <= product.maxStudents) return undefined;
	return `${product.name} har plass til ${product.maxStudents}.`;
}

const MAX_STUDENTS = 1000;
export const MISSING_PRODUCT = "Velg hva slags arrangement dere ønsker.";

const students = z
	.number({ error: "Oppgi antall studenter som et helt tall." })
	.int("Oppgi antall studenter som et helt tall.")
	.min(1, "Oppgi minst 1 student.")
	.max(MAX_STUDENTS, `Oppgi høyst ${MAX_STUDENTS} studenter.`);

export const applicationContactSchema = z.object({
	name: buildTextSchema(100, "Skriv navnet til kontaktpersonen."),
	email: buildEmailSchema("Skriv en gyldig e-postadresse til kontaktpersonen."),
	phone: z
		.string({ error: "Skriv et gyldig telefonnummer." })
		.trim()
		.regex(/^\+?[\d ]{8,20}$/, "Skriv et gyldig telefonnummer."),
});

const applicationFields = z.object({
	orgNumber: buildOrgNumberSchema("Velg bedriften."),
	newCompany: newCompanySchema.optional(),
	companyChanges: companyChangesSchema.optional(),
	contact: applicationContactSchema,
	productId: z.string({ error: MISSING_PRODUCT }).min(1, MISSING_PRODUCT),
	minStudents: students,
	maxStudents: students,
	description: buildTextSchema(2000, "Beskriv arrangementet med høyst 2000 tegn."),
	availableDates: z
		.array(z.string().refine(isIsoDate, "Ugyldig dato."), { error: "Velg minst én dato." })
		.min(1, "Velg minst én dato.")
		.max(60, "Velg høyst 60 datoer.")
		.refine((dates) => new Set(dates).size === dates.length, "Hver dato kan bare velges én gang."),
	datePreferences: buildOptionalTextSchema(500, "Datopreferanser kan ha høyst 500 tegn."),
	venue: z.enum(APPLICATION_VENUES, { error: "Velg sted." }),
	wantsToUseEscape: z.enum(ESCAPE_ANSWERS, {
		error: "Svar på om dere vil bruke Escape.",
	}),
	foodAndDrinks: z.boolean({ error: "Svar på om studentene får mat og drikke." }),
	foodPurchasedBy: z.enum(FOOD_PURCHASERS, {
		error: "Velg hvem som kjøper inn mat og drikke.",
	}),
	billing: z
		.object({
			...billingAddressChoice,
			reference: buildOptionalTextSchema(100, "Referansen kan ha høyst 100 tegn."),
			ehfInvoice: z.boolean().default(false),
		})
		.superRefine(requireBillingAddress),
	targetDegrees: z.array(z.enum(DEGREE_TYPES, { error: "Ugyldig grad." })).max(DEGREE_TYPES.length),
	targetStudyPrograms: z
		.array(z.enum(STUDY_PROGRAMS, { error: "Ugyldig studieprogram." }))
		.max(STUDY_PROGRAMS.length),
	additionalInfo: buildOptionalTextSchema(
		2000,
		"«Noe dere vil legge til?» kan ha høyst 2000 tegn.",
	),
	consent: z.literal(true, { error: "Kryss av her, så vi kan ta vare på søknaden deres." }),
});

function requireStudentRange(
	form: Readonly<{ minStudents: number; maxStudents: number }>,
	ctx: z.RefinementCtx,
) {
	if (form.minStudents <= form.maxStudents) return;
	ctx.addIssue({
		code: "custom",
		path: ["minStudents"],
		message: "Minste antall kan ikke være større enn høyeste antall.",
	});
}

export const applicationFormSchema = applicationFields.superRefine(requireStudentRange);

export const applicationEditSchema = applicationFields
	.omit({ newCompany: true, companyChanges: true })
	.partial({ billing: true })
	.superRefine(requireStudentRange);

export type ApplicationForm = z.infer<typeof applicationFormSchema>;

export const APPLICATION_CONFIRM_PATH = "/bestill-bedpres/bekreft";

export const TERMS_PATH = "/bestill-bedpres/vilkar";

export function buildTermsPath(semesterId: string): string {
	return `${TERMS_PATH}/${semesterId}`;
}

export const OFFER_PATH = "/bestill-bedpres/tilbud";

export function buildOfferPath(token: string): string {
	return `${OFFER_PATH}/${token}`;
}
