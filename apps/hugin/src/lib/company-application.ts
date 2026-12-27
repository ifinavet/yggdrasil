import type { DeepKeys } from "@tanstack/react-form";
import { billingAddressSchema } from "@workspace/shared/companies/billing-address";
import { orderBillingSchema } from "@workspace/shared/job-listing-orders";
import {
	applicationFormSchema,
	MISSING_PRODUCT,
	studentCapIssue,
} from "@workspace/shared/semester/application";
import { ESCAPE_ANSWERS, FOOD_PURCHASERS, VENUES } from "@workspace/shared/semester/labels";
import { ORG_NUMBER_PATTERN } from "@workspace/shared/semester/org-number";
import { hasDeadlinePassed } from "@workspace/shared/time";
import { z } from "zod";
import { COMPANY_APPLICATION_COPY } from "./company-application-questions";
import { type CompanyOnFile, changesToSend } from "./company-changes";
import { companyCopy } from "./job-listing-order/copy";

const chosenCompanySchema = z.object({
	orgNumber: z.string().regex(ORG_NUMBER_PATTERN),
	name: z.string(),
	organizationForm: z.string().optional(),
	city: z.string().optional(),
	companyId: z.string().optional(),
});

export type ChosenCompany = z.infer<typeof chosenCompanySchema>;

const answer = z.string().catch("");

function choice<const T extends readonly [string, ...string[]]>(options: T) {
	return z.union([z.enum(options), z.literal("")]).catch("");
}

export const emptyNewCompany = { displayName: "", description: "", logo: "" };

const companyProfileDraft = z
	.object({ displayName: answer, description: answer, logo: answer })
	.catch(() => ({ ...emptyNewCompany }));

export const applicationDraftSchema = z.object({
	company: chosenCompanySchema.nullable().catch(null),
	newCompany: companyProfileDraft,
	companyCorrect: choice(["yes", "no"]),
	companyChanges: companyProfileDraft,
	contact: z
		.object({ name: answer, email: answer, phone: answer })
		.catch(() => ({ name: "", email: "", phone: "" })),
	productId: answer,
	students: answer,
	description: answer,
	availableDates: z.array(z.string()).catch([]),
	datePreferences: answer,
	venue: choice(VENUES),
	foodAndDrinks: z.boolean().nullable().catch(null),
	foodPurchasedBy: choice(FOOD_PURCHASERS),
	wantsToUseEscape: choice(ESCAPE_ANSWERS),
	billing: z
		.object({
			addressId: answer,
			address: answer,
			email: answer,
			reference: answer,
			ehfInvoice: z.boolean().catch(false),
		})
		.catch(() => ({ addressId: "", address: "", email: "", reference: "", ehfInvoice: false })),
	additionalInfo: answer,
	consent: z.boolean().catch(false),
});

export type ApplicationDraft = z.infer<typeof applicationDraftSchema>;

export type DraftField = DeepKeys<ApplicationDraft>;

const COMPANY_FIELDS = [
	"newCompany.displayName",
	"newCompany.description",
	"newCompany.logo",
	"companyCorrect",
	"companyChanges",
	"companyChanges.displayName",
	"companyChanges.description",
	"companyChanges.logo",
] as const satisfies readonly DraftField[];

export function emptyDraft(): ApplicationDraft {
	return applicationDraftSchema.parse({});
}

export const QUESTION_KEYS = [
	"company",
	"contact",
	"productId",
	"students",
	"description",
	"availableDates",
	"datePreferences",
	"venue",
	"foodAndDrinks",
	"wantsToUseEscape",
	"billing",
	"additionalInfo",
	"consent",
] as const satisfies readonly DraftField[];
export type QuestionKey = (typeof QUESTION_KEYS)[number];

const OPTIONAL_QUESTIONS = new Set<QuestionKey>(["datePreferences", "additionalInfo"]);

export const REQUIRED_QUESTIONS = QUESTION_KEYS.filter((key) => !OPTIONAL_QUESTIONS.has(key));

export function isOptionalQuestion(key: QuestionKey): boolean {
	return OPTIONAL_QUESTIONS.has(key);
}

export function questionNumber(key: QuestionKey): number {
	return QUESTION_KEYS.indexOf(key) + 1;
}

const QUESTION_FIELDS: Partial<Record<QuestionKey, DraftField[]>> = {
	company: ["company", ...COMPANY_FIELDS],
	foodAndDrinks: ["foodAndDrinks", "foodPurchasedBy"],
};

const STUDENT_COUNT = /^(\d{1,4})(?:\s*[-–]\s*(\d{1,4}))?$/;

export function parseStudentCount(value: string): { min: number; max: number } | null {
	const match = STUDENT_COUNT.exec(value.trim());
	if (!match?.[1]) return null;
	const min = Number(match[1]);
	return { min, max: match[2] ? Number(match[2]) : min };
}

function optional(value: string): string | undefined {
	const trimmed = value.trim();
	return trimmed === "" ? undefined : trimmed;
}

function answered<T extends string>(value: T | ""): T | undefined {
	return value === "" ? undefined : value;
}

export type SubmissionCandidate = { [K in keyof z.input<typeof applicationFormSchema>]: unknown };

export function toSubmission(
	draft: ApplicationDraft,
	companyOnFile: CompanyOnFile | null = null,
): SubmissionCandidate {
	const students = parseStudentCount(draft.students);
	return {
		orgNumber: draft.company?.orgNumber ?? "",
		newCompany: draft.company && !draft.company.companyId ? draft.newCompany : undefined,
		companyChanges: draft.company?.companyId ? changesToSend(draft, companyOnFile) : undefined,
		contact: {
			name: draft.contact.name,
			email: draft.contact.email.trim(),
			phone: draft.contact.phone,
		},
		productId: draft.productId,
		minStudents: students?.min,
		maxStudents: students?.max,
		description: draft.description,
		availableDates: draft.availableDates,
		datePreferences: optional(draft.datePreferences),
		venue: answered(draft.venue),
		wantsToUseEscape: answered(draft.wantsToUseEscape),
		foodAndDrinks: draft.foodAndDrinks ?? undefined,
		foodPurchasedBy: draft.foodAndDrinks === false ? "undecided" : answered(draft.foodPurchasedBy),
		billing: {
			...(draft.billing.addressId
				? { addressId: draft.billing.addressId }
				: {
						address: optional(draft.billing.address),
						email: optional(draft.billing.email),
					}),
			reference: optional(draft.billing.reference),
			ehfInvoice: draft.billing.ehfInvoice,
		},
		targetDegrees: [],
		targetStudyPrograms: [],
		additionalInfo: optional(draft.additionalInfo),
		consent: draft.consent,
	};
}

function requireMaxLength(schema: { maxLength: number | null }): number {
	if (schema.maxLength === null) throw new Error("The shared schema sets no maximum length.");
	return schema.maxLength;
}

const { shape } = applicationFormSchema;

export const TEXT_LIMITS = {
	description: requireMaxLength(shape.description),
	datePreferences: requireMaxLength(shape.datePreferences.unwrap()),
	billingAddress: requireMaxLength(billingAddressSchema.shape.address),
	additionalInfo: requireMaxLength(shape.additionalInfo.unwrap()),
};

const FIELD_OF_SUBMISSION_KEY: Partial<Record<PropertyKey, DraftField>> = {
	orgNumber: "company",
	minStudents: "students",
	maxStudents: "students",
};

export type OfferedProduct = { _id: string; name: string; maxStudents?: number };

function studentCountIssue(
	draft: ApplicationDraft,
	products: readonly OfferedProduct[],
): string | undefined {
	if (draft.students.trim() === "") return undefined;
	const range = parseStudentCount(draft.students);
	if (!range) return COMPANY_APPLICATION_COPY.students.unreadable;
	const { min, max } = range;
	if (min > max) return "Minste antall kan ikke være større enn høyeste antall.";

	const product = products.find(({ _id }) => _id === draft.productId);
	return product && studentCapIssue(product, max);
}

export type DraftErrors = Partial<Record<DraftField, string>>;

function schemaErrors(draft: ApplicationDraft, companyOnFile: CompanyOnFile | null): DraftErrors {
	const errors: DraftErrors = {};
	const result = applicationFormSchema.safeParse(toSubmission(draft, companyOnFile));
	for (const { path, message } of result.error?.issues ?? []) {
		const [key] = path;
		if (key === undefined) continue;
		if (key === "newCompany" || key === "companyChanges") {
			errors[path.join(".") as DraftField] ??= message;
			continue;
		}
		const field = FIELD_OF_SUBMISSION_KEY[key] ?? key;
		if (field in draft) errors[field as DraftField] ??= message;
	}
	return errors;
}

export function draftErrors(
	draft: ApplicationDraft,
	products?: readonly OfferedProduct[],
	companyOnFile: CompanyOnFile | null = null,
): DraftErrors {
	const errors = schemaErrors(draft, companyOnFile);

	if (draft.company?.companyId && companyOnFile && !draft.companyCorrect)
		errors.companyCorrect = companyCopy.answerRequired;

	if (products && !products.some(({ _id }) => _id === draft.productId))
		errors.productId ??= MISSING_PRODUCT;
	const studentIssue = studentCountIssue(draft, products ?? []);
	if (studentIssue) errors.students = studentIssue;
	const billing = orderBillingSchema.safeParse(toSubmission(draft).billing);
	if (!billing.success) errors.billing = billing.error.issues[0]?.message;

	return errors;
}

export function questionError(errors: DraftErrors, key: QuestionKey): string | undefined {
	return (QUESTION_FIELDS[key] ?? [key]).map((field) => errors[field]).find(Boolean);
}

export function firstInvalidQuestion(errors: DraftErrors): QuestionKey | undefined {
	return QUESTION_KEYS.find((key) => questionError(errors, key) !== undefined);
}

export function answeredCount(errors: DraftErrors): number {
	return REQUIRED_QUESTIONS.filter((key) => questionError(errors, key) === undefined).length;
}

export function validateApplicationDraft(
	{ value }: { value: ApplicationDraft },
	products?: readonly OfferedProduct[],
	companyOnFile?: CompanyOnFile | null,
) {
	const errors = draftErrors(value, products, companyOnFile);
	return Object.keys(errors).length > 0 ? { fields: errors } : undefined;
}

export function draftSemesterId<T extends { _id: string; applicationDeadline: string }>(
	semesters: readonly T[],
	draftId: string | null,
	today: string,
): string | null {
	const draft = semesters.find((semester) => semester._id === draftId);
	return draft && !hasDeadlinePassed(draft, today) ? draft._id : null;
}
