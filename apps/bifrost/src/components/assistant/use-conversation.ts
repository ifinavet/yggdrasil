import { useAuth } from "@workspace/auth/client";
import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage, retry } from "@workspace/shared/utils";
import { useAction, useConvex, useMutation } from "convex/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";
import type { AssistantAnswer } from "./answer";
import {
	clearPendingQuestion,
	type PendingQuestion,
	readPendingQuestion,
	savePendingQuestion,
} from "./pending-question";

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
const MAX_ASK_TRIES = 6;
const CONNECTION_ERROR = "Fikk ikke kontakt med Bifrost. Sjekk at du er på nett, og prøv igjen.";

export function useConversation() {
	const convex = useConvex();
	const { isAuthenticated } = useConvexAuth();
	const { userId } = useAuth();
	const ask = useAction(api.assistant.chat.ask);
	const stopAnswer = useMutation(api.assistant.progress.stop);
	const [{ id, turns }, setConversation] = useState(EMPTY);
	const latestAction = useRef(0);
	const latest = turns.at(-1);
	const pending = latest !== undefined && !latest.answer && !latest.error && !latest.stopped;

	async function requestAnswer(request: PendingQuestion, answered: Turn[]) {
		const { conversationId, ...turn } = request;
		const finish = (result: Partial<Turn>, savedId = conversationId) => {
			if (readPendingQuestion(userId)?.questionId === turn.questionId) clearPendingQuestion();
			setConversation((current) => {
				const lastTurn = current.turns.at(-1);
				if (lastTurn?.questionId !== turn.questionId) return current;
				const earlier = answered.filter(({ turnId }) => !turnId || turnId !== result.turnId);
				return { id: savedId, turns: [...earlier, { ...lastTurn, ...result }] };
			});
		};
		latestAction.current++;
		savePendingQuestion(userId, request);
		setConversation({ id: conversationId, turns: [...answered, turn] });
		try {
			const { conversationId: savedId, ...result } = await retry(() => ask(request), {
				maxTries: MAX_ASK_TRIES,
			});
			finish(result, savedId);
		} catch (error) {
			finish({ error: getConvexErrorMessage(error, CONNECTION_ERROR) });
		}
	}

	const send = (question: string) =>
		requestAnswer(
			{ conversationId: id, questionId: crypto.randomUUID(), question },
			turns.filter(({ answer }) => answer),
		);

	async function loadTurns(conversationId?: ConversationId): Promise<Turn[]> {
		if (!conversationId) return [];
		const saved = await convex.query(api.assistant.conversations.turns, { conversationId });
		return saved.map((turn) => ({ ...turn, questionId: crypto.randomUUID() }));
	}

	const resume = useEffectEvent(async () => {
		const request = readPendingQuestion(userId);
		if (!request || turns.length > 0) return;
		const action = ++latestAction.current;
		const answered = await loadTurns(request.conversationId).catch(() => []);
		if (action === latestAction.current) await requestAnswer(request, answered);
	});
	useEffect(() => {
		if (isAuthenticated) void resume();
	}, [isAuthenticated]);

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
		const saved = await loadTurns(conversationId);
		if (action !== latestAction.current) return;
		clearPendingQuestion();
		setConversation({ id: conversationId, turns: saved });
	}

	function startConversation() {
		latestAction.current++;
		clearPendingQuestion();
		setConversation(EMPTY);
	}

	async function replaceConversation(deletion: Promise<unknown>) {
		const action = latestAction.current;
		await deletion;
		if (action === latestAction.current) startConversation();
	}

	return { id, turns, pending, send, stop, open, startConversation, replaceConversation };
}
