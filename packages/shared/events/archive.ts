import { z } from "zod";
import { JOB_TYPES } from "../constants/job-types";
import { defaultFeedbackFields } from "../feedback/default-fields";
import { buildFeedbackAnswersSchema, type FeedbackAnswers } from "../feedback/validation";
import { FIRST_INSIGHT_START } from "../insight/semesters";
import { getEventSemesterRange } from "../time";

const BIFROST_START = getEventSemesterRange("høst", 2025).start;

export const archiveKey = z.string().trim().min(1).max(200);
const count = z.number().int().nonnegative();

const answersSchema = buildFeedbackAnswersSchema(
	defaultFeedbackFields.map((field) => ({ ...field, required: false })),
).transform((answers) => ({ ...answers }) as FeedbackAnswers);
const archivedAnswers = z
	.array(z.object({ submittedAt: z.number(), data: answersSchema }))
	.max(300);

export const archivedCompanySchema = z.object({
	name: z.string().trim().min(1).max(200),
	registryName: z.string().trim().min(1).max(200),
	orgNumber: z.number().int().min(100_000_000).max(999_999_999),
	logo: z.base64(),
});

export const archivedEventSchema = z.object({
	key: archiveKey,
	eventStart: z.number(),
	title: z.string().trim().min(1).max(200),
	company: z.string().trim().min(1).max(200),
	location: z.string().trim().min(1).max(200).optional(),
	participationLimit: count.optional(),
	registered: count.optional(),
	attended: count.optional(),
	respondents: count.optional(),
	answers: archivedAnswers,
});

export const archivedFeedbackSchema = z.object({
	key: archiveKey,
	eventStart: z.number(),
	title: z.string().trim().min(1).max(200),
	answers: archivedAnswers.min(1),
});

export const archivedListingSchema = z
	.object({
		key: archiveKey,
		title: z.string().trim().min(1).max(200),
		type: z.enum([...JOB_TYPES, "Sommerjobb eller internship", "Annet"]),
		company: z.string().trim().min(1).max(200),
		publishedAt: z
			.number()
			.min(FIRST_INSIGHT_START, "Annonsen er sendt inn før det første semesteret i Innsikt.")
			.lt(BIFROST_START, "Bare annonser fra før høsten 2025 kan legges i arkivet."),
		deadline: z.number(),
	})
	.refine(({ publishedAt, deadline }) => deadline >= publishedAt, {
		message: "Fristen kan ikke være før annonsen ble sendt inn.",
	});

const archivedCompanies = z
	.array(archivedCompanySchema)
	.max(200)
	.refine(
		(companies) =>
			new Set(companies.map(({ name }) => name)).size === companies.length &&
			new Set(companies.map(({ orgNumber }) => orgNumber)).size === companies.length,
		{ message: "Hver bedrift kan bare stå én gang i filen." },
	);

export const eventArchiveSchema = z.object({
	companies: archivedCompanies,
	events: z.array(archivedEventSchema).max(2000),
	feedback: z.array(archivedFeedbackSchema).max(500),
});

export const listingArchiveSchema = z.object({
	companies: archivedCompanies,
	listings: z
		.array(archivedListingSchema)
		.max(1000)
		.refine((listings) => new Set(listings.map(({ key }) => key)).size === listings.length, {
			message: "Hver annonse må ha sin egen nøkkel i filen.",
		}),
});

export type ArchivedCompany = z.infer<typeof archivedCompanySchema>;
export type ArchivedEvent = z.infer<typeof archivedEventSchema>;
export type ArchivedFeedback = z.infer<typeof archivedFeedbackSchema>;
export type EventArchive = z.infer<typeof eventArchiveSchema>;
export type ListingArchive = z.infer<typeof listingArchiveSchema>;
