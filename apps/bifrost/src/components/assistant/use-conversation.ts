import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { convexErrorMessage } from "@workspace/shared/utils";
import { useAction, useConvex, useMutation } from "convex/react";
import { useRef, useState } from "react";
import type { AssistantAnswer } from "./answer";

export type ConversationId = Id<"assistantConversations">;

type Turn = {
	questionId: string;
	question: string;
	answer?: AssistantAnswer;
	error?: string;
	stopped?: boolean;
};
type ConversationState = { id?: ConversationId; turns: Turn[] };

const EMPTY: ConversationState = { turns: [] };

export function useConversation() {
	const convex = useConvex();
	const ask = useAction(api.assistant.chat.ask);
	const stopAnswer = useMutation(api.assistant.progress.stop);
	const [{ id, turns }, setConversation] = useState(EMPTY);
	const latestAction = useRef(0);
	const latest = turns.at(-1);
	const pending = latest !== undefined && !latest.answer && !latest.error && !latest.stopped;

	async function send(question: string) {
		const turn = { questionId: crypto.randomUUID(), question };
		const answered = turns.filter(({ answer }) => answer);
		const finish = (result: Partial<Turn>, conversationId = id) =>
			setConversation((current) => {
				const asked = current.turns.at(-1);
				return asked?.questionId === turn.questionId
					? { id: conversationId, turns: [...answered, { ...asked, ...result }] }
					: current;
			});
		latestAction.current++;
		setConversation({ id, turns: [...answered, turn] });
		try {
			const { conversationId, answer } = await ask({ conversationId: id, ...turn });
			finish({ answer }, conversationId);
		} catch (error) {
			finish({ error: convexErrorMessage(error, "Noe gikk galt. Prøv igjen.") });
		}
	}

	async function stop() {
		if (!latest || !pending) return;
		setConversation({ id, turns: [...turns.slice(0, -1), { ...latest, stopped: true }] });
		await stopAnswer({ questionId: latest.questionId });
	}

	async function open(conversationId: ConversationId) {
		const action = ++latestAction.current;
		if (conversationId === id) return;
		const saved = await convex.query(api.assistant.conversations.turns, { conversationId });
		if (action !== latestAction.current) return;
		setConversation({
			id: conversationId,
			turns: saved.map((turn) => ({ ...turn, questionId: crypto.randomUUID() })),
		});
	}

	function startNew() {
		latestAction.current++;
		setConversation(EMPTY);
	}

	return { id, turns, pending, send, stop, open, startNew };
}
