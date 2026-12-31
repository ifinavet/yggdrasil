import { z } from "zod";
import { MAX_ASSISTANT_REPORT_LENGTH } from "../constants/assistant";
import { ORG_NUMBER_PATTERN } from "../semester/org-number";

export const SUBMISSION_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

export function buildTextSchema(max: number, message: string) {
	return z.string({ error: message }).trim().min(1, message).max(max, message);
}

export function buildOptionalTextSchema(max: number, message: string) {
	return z.string({ error: message }).trim().max(max, message).optional();
}

export function buildEmailSchema(message: string) {
	return z.email({ error: message }).max(254, message);
}

export const phoneSchema = z
	.string()
	.trim()
	.regex(/^(\+?[\d ]{8,20})?$/, "Skriv et gyldig telefonnummer.");

export function buildOrgNumberSchema(message: string) {
	return z.string({ error: message }).regex(ORG_NUMBER_PATTERN, message);
}

const MAX_STUDENTS = 1000;

export const studentCountSchema = z
	.number({ error: "Oppgi antall studenter som et helt tall." })
	.int("Oppgi antall studenter som et helt tall.")
	.min(1, "Oppgi minst 1 student.")
	.max(MAX_STUDENTS, `Oppgi høyst ${MAX_STUDENTS} studenter.`);

export const assistantReportSchema = z.object({
	comment: buildOptionalTextSchema(
		MAX_ASSISTANT_REPORT_LENGTH,
		`Kommentaren kan ha høyst ${MAX_ASSISTANT_REPORT_LENGTH} tegn.`,
	),
});
