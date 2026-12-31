import { z } from "zod";
import { fromBase64, toVariableName } from "../utils";
import { sum } from "../utils/list";

export const reportAccessDeniedMessage = "Du må være intern for å se rapporten.";

export const reportRecipientSchema = z.object({
	recipientEmail: z.string().trim().max(254).pipe(z.email("Skriv inn en gyldig e-postadresse.")),
});

import { type FeedbackAnswers, type FeedbackField, feedbackYesNoSchema } from "./validation";

export const channelQuestionKey = "word_of_mouth";

export const isCompanyQuestion = (key: string) => key !== channelQuestionKey;

export interface ReportBucket {
	value: string;
	label: string;
	count: number;
}
export interface ReportQuestion extends FeedbackField {
	answered: number;
	buckets: ReportBucket[];
}
export interface ReportTextAnswer {
	id: string;
	fieldKey: string;
	text: string;
	visible: boolean;
}
export type RegistrantStatistics = Record<string, Record<string, Record<string, number>>>;

export function countRegistrants(registrants: RegistrantStatistics) {
	const programCounts = new Map<string, number>();
	const degrees = Object.entries(registrants).map(([degree, programs]) => {
		let count = 0;
		for (const [program, years] of Object.entries(programs)) {
			const students = sum(Object.values(years));
			count += students;
			programCounts.set(program, (programCounts.get(program) ?? 0) + students);
		}
		return { degree, count };
	});
	const programs = [...programCounts]
		.map(([program, count]) => ({ program: fromBase64(program), count }))
		.sort((a, b) => b.count - a.count);
	return { degrees, programs };
}

export function calculateRegistrantTotals(registrants: RegistrantStatistics) {
	const { degrees, programs } = countRegistrants(registrants);
	const degreeTotals = degrees.map(({ degree: name, count }) => {
		const degree = name.toLowerCase();
		return { degree, num: count, fill: `var(--color-${degree})` };
	});
	const programTotals = programs.map(({ program: name, count }) => {
		const program = toVariableName(name);
		return { program, num: count, fill: `var(--color-${program})` };
	});
	return { degreeTotals, programTotals };
}

export interface FeedbackReport {
	registrants?: RegistrantStatistics;
	eventTitle: string;
	eventStart: number;
	companyName: string;
	companyLogoUrl: string | null;
	totalResponses: number;
	questions: ReportQuestion[];
}

function buildReportBuckets(field: FeedbackField): ReportBucket[] {
	if (field.type === "rating")
		return [5, 4, 3, 2, 1].map((value) => ({
			value: String(value),
			label: String(value),
			count: 0,
		}));
	if (field.type === "yesNo")
		return [
			{ value: "ja", label: "Ja", count: 0 },
			{ value: "nei", label: "Nei", count: 0 },
		];
	const buckets = (field.options ?? []).map((value) => ({ value, label: value, count: 0 }));
	if (field.type === "options" && field.allowOther)
		buckets.push({ value: "", label: "Annet", count: 0 });
	return buckets;
}

export function createReportQuestions(fields: FeedbackField[]): ReportQuestion[] {
	return fields.map((field) => ({ ...field, answered: 0, buckets: buildReportBuckets(field) }));
}

function addChoiceAnswers(question: ReportQuestion, answer: FeedbackAnswers[string]) {
	const textAnswers: { fieldKey: string; text: string }[] = [];
	const values = Array.isArray(answer) ? answer : [String(answer)];
	for (const value of values) {
		const bucket = question.buckets.find((item) => item.value === value);
		if (bucket) bucket.count += 1;
		else if (question.type === "options" && question.allowOther) {
			const otherBucket = question.buckets.find((item) => item.value === "");
			if (otherBucket) otherBucket.count += 1;
			textAnswers.push({ fieldKey: question.key, text: value });
		}
	}
	return textAnswers;
}

export function addResponseToReport(questions: ReportQuestion[], data: FeedbackAnswers) {
	const textAnswers: { fieldKey: string; text: string }[] = [];
	for (const question of questions) {
		const answer: FeedbackAnswers[string] | undefined = Object.getOwnPropertyDescriptor(
			data,
			question.key,
		)?.value;
		if (answer === undefined || answer === "" || (Array.isArray(answer) && answer.length === 0))
			continue;
		question.answered += 1;
		if (question.type === "text") {
			textAnswers.push({ fieldKey: question.key, text: String(answer) });
			continue;
		}
		textAnswers.push(...addChoiceAnswers(question, answer));
	}
	return textAnswers;
}

export function calculateHighlightTotals(questions: readonly ReportQuestion[]) {
	const satisfaction = questions.find(
		(question) => question.key === "satisfaction" && question.type === "rating",
	);
	const employment = questions.find(
		(question) => question.key === "want_to_work" && question.type === "yesNo",
	);
	return {
		ratingSum:
			satisfaction?.buckets.reduce(
				(total, bucket) => total + Number(bucket.value) * bucket.count,
				0,
			) ?? 0,
		ratings: satisfaction?.answered ?? 0,
		workInterest:
			employment?.buckets.find((bucket) => bucket.value === feedbackYesNoSchema.enum.ja)?.count ??
			0,
		employmentAnswers: employment?.answered ?? 0,
	};
}

export type HighlightTotals = ReturnType<typeof calculateHighlightTotals>;

export function buildReportHighlights(report: FeedbackReport) {
	const { ratingSum, ratings, workInterest, employmentAnswers } = calculateHighlightTotals(
		report.questions,
	);
	return {
		rating: ratings ? ratingSum / ratings : null,
		employment: employmentAnswers ? workInterest / employmentAnswers : null,
	};
}
