import { MINUTE_MS } from "@workspace/shared/time";
import { z } from "zod";
import type { ConversationId, FileId, TurnId } from "./use-conversation";

export const PENDING_KEY = "assistant-pending-question";
const MAX_AGE_MS = 10 * MINUTE_MS;

const pendingQuestion = z.object({
	questionId: z.string(),
	question: z.string(),
	files: z
		.array(z.object({ fileId: z.custom<FileId>((id) => typeof id === "string"), name: z.string() }))
		.optional(),
	conversationId: z.custom<ConversationId>((id) => typeof id === "string").optional(),
	lastTurnId: z.custom<TurnId>((id) => typeof id === "string").optional(),
	askedAt: z.number(),
	userId: z.string(),
});

export type AttachedFile = NonNullable<z.infer<typeof pendingQuestion>["files"]>[number];
export type PendingQuestion = Omit<z.infer<typeof pendingQuestion>, "askedAt" | "userId">;
type UserId = string | null | undefined;

export function savePendingQuestion(userId: UserId, question: PendingQuestion) {
	const stored = { ...question, userId, askedAt: Date.now() };
	try {
		sessionStorage.setItem(PENDING_KEY, JSON.stringify(stored));
	} catch {}
}

export function readPendingQuestion(owner: UserId) {
	try {
		const { askedAt, userId, ...question } = pendingQuestion.parse(
			JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null"),
		);
		return userId === owner && askedAt > Date.now() - MAX_AGE_MS ? question : null;
	} catch {
		return null;
	}
}

export function clearPendingQuestion() {
	try {
		sessionStorage.removeItem(PENDING_KEY);
	} catch {}
}
