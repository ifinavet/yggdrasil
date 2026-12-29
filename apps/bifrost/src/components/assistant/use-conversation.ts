import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { convexErrorMessage } from "@workspace/shared/utils";
import { useAction, useConvex } from "convex/react";
import { useState } from "react";
import type { AssistantAnswer } from "./answer";

export type ConversationId = Id<"assistantConversations">;

type Turn = { questionId: string; question: string; answer?: AssistantAnswer; error?: string };
type ConversationState = { id?: ConversationId; turns: Turn[] };

const EMPTY: ConversationState = { turns: [] };

export function useConversation() {
	const convex = useConvex();
	const ask = useAction(api.assistant.chat.ask);
	const [{ id, turns }, setConversation] = useState(EMPTY);
	const latest = turns.at(-1);
	const pending = latest !== undefined && !latest.answer && !latest.error;

	async function send(question: string) {
		const turn = { questionId: crypto.randomUUID(), question };
		const answered = turns.filter(({ answer }) => answer);
		const finish = (result: Partial<Turn>, conversationId = id) =>
			setConversation((current) =>
				current.turns.at(-1)?.questionId === turn.questionId
					? { id: conversationId, turns: [...answered, { ...turn, ...result }] }
					: current,
			);
		setConversation({ id, turns: [...answered, turn] });
		try {
			const { conversationId, answer } = await ask({ conversationId: id, ...turn });
			finish({ answer }, conversationId);
		} catch (error) {
			finish({ error: convexErrorMessage(error, "Noe gikk galt. Prøv igjen.") });
		}
	}

	async function open(conversationId: ConversationId) {
		const saved = await convex.query(api.assistant.conversations.turns, { conversationId });
		setConversation({
			id: conversationId,
			turns: saved.map((turn) => ({ ...turn, questionId: crypto.randomUUID() })),
		});
	}

	return { id, turns, pending, send, open, startNew: () => setConversation(EMPTY) };
}

export type Conversation = ReturnType<typeof useConversation>;
