import { z } from "zod";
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

export function buildOrgNumberSchema(message: string) {
	return z.string({ error: message }).regex(ORG_NUMBER_PATTERN, message);
}
