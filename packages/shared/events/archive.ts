import { z } from "zod";
import { defaultFeedbackFields } from "../feedback/default-fields";
import { buildFeedbackAnswersSchema, type FeedbackAnswers } from "../feedback/validation";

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

export const eventArchiveSchema = z.object({
	companies: z.array(archivedCompanySchema).max(200),
	events: z.array(archivedEventSchema).max(2000),
	feedback: z.array(archivedFeedbackSchema).max(500),
});

export type ArchivedCompany = z.infer<typeof archivedCompanySchema>;
export type ArchivedEvent = z.infer<typeof archivedEventSchema>;
export type ArchivedFeedback = z.infer<typeof archivedFeedbackSchema>;
export type EventArchive = z.infer<typeof eventArchiveSchema>;
