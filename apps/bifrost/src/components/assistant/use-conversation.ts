import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { useAction, useConvex, useMutation } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { AssistantAnswer } from "./answer";

export type ConversationId = Id<"assistantConversations">;

type Turn = {
	questionId: string;
	turnId?: Id<"assistantTurns">;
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
				const lastTurn = current.turns.at(-1);
				return lastTurn?.questionId === turn.questionId
					? { id: conversationId, turns: [...answered, { ...lastTurn, ...result }] }
					: current;
			});
		latestAction.current++;
		setConversation({ id, turns: [...answered, turn] });
		try {
			const { conversationId, ...result } = await ask({ conversationId: id, ...turn });
			finish(result, conversationId);
		} catch (error) {
			finish({ error: getConvexErrorMessage(error, "Noe gikk galt. Prøv igjen.") });
		}
	}

	async function stop() {
		if (!latest || !pending) return;
		const { questionId } = latest;
		const setStopped = (stopped: boolean) =>
			setConversation((current) => ({
				...current,
				turns: current.turns.map((turn) =>
					turn.questionId === questionId ? { ...turn, stopped } : turn,
				),
			}));
		setStopped(true);
		try {
			await stopAnswer({ questionId });
		} catch (error) {
			setStopped(false);
			toast.error(getConvexErrorMessage(error, "Fikk ikke stoppet svaret. Prøv igjen."));
		}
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

	function startConversation() {
		latestAction.current++;
		setConversation(EMPTY);
	}

	async function replaceConversation(deletion: Promise<unknown>) {
		const action = latestAction.current;
		await deletion;
		if (action === latestAction.current) startConversation();
	}

	return { id, turns, pending, send, stop, open, startConversation, replaceConversation };
}
