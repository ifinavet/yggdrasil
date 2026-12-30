import { MINUTE_MS } from "@workspace/shared/time";
import { z } from "zod";
import type { ConversationId } from "./use-conversation";

export const PENDING_KEY = "assistant-pending-question";
const MAX_AGE_MS = 10 * MINUTE_MS;

const pendingQuestion = z.object({
	questionId: z.string(),
	question: z.string(),
	conversationId: z.custom<ConversationId>((id) => typeof id === "string").optional(),
	askedAt: z.number(),
});

export type PendingQuestion = Omit<z.infer<typeof pendingQuestion>, "askedAt">;

export function savePendingQuestion(question: PendingQuestion) {
	try {
		sessionStorage.setItem(PENDING_KEY, JSON.stringify({ ...question, askedAt: Date.now() }));
	} catch {}
}

export function readPendingQuestion() {
	try {
		const { askedAt, ...question } = pendingQuestion.parse(
			JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null"),
		);
		return askedAt > Date.now() - MAX_AGE_MS ? question : null;
	} catch {
		return null;
	}
}

export function clearPendingQuestion(questionId?: string) {
	if (questionId && readPendingQuestion()?.questionId !== questionId) return;
	try {
		sessionStorage.removeItem(PENDING_KEY);
	} catch {}
}
