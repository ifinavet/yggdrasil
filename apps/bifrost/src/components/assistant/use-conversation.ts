import { useAuth } from "@workspace/auth/client";
import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage, retry } from "@workspace/shared/utils";
import { useAction, useConvex, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { toast } from "sonner";
import type { AssistantAnswer } from "./answer";
import {
	type AttachedFile,
	clearPendingQuestion,
	type PendingQuestion,
	readPendingQuestion,
	savePendingQuestion,
} from "./pending-question";

export type ConversationId = Id<"assistantConversations">;
export type FileId = Id<"assistantFiles">;
export type TurnId = Id<"assistantTurns">;
type AskRequest = Omit<PendingQuestion, "lastTurnId">;

type Turn = {
	questionId: string;
	turnId?: TurnId;
	question: string;
	files?: AttachedFile[];
	answer?: AssistantAnswer;
	error?: string;
	isLost?: boolean;
	isStopped?: boolean;
};
type ConversationState = { id?: ConversationId; turns: Turn[] };

const EMPTY: ConversationState = { turns: [] };
const MAX_ASK_TRIES = 6;
const MAX_LOAD_TRIES = 3;
const CONNECTION_ERROR = "Fikk ikke kontakt med Bifrost. Sjekk at du er på nett, og prøv igjen.";
const OTHER_USER = "Du har byttet bruker. Still spørsmålet på nytt.";
const LOAD_ERROR = "Fikk ikke hentet samtalen. Last inn siden på nytt.";

const listFileIds = (files?: readonly AttachedFile[]) => files?.map(({ fileId }) => fileId);

const isConnectionError = (error: unknown) => !(error instanceof ConvexError);

export function useConversation() {
	const convex = useConvex();
	const { isAuthenticated } = useConvexAuth();
	const { userId } = useAuth();
	const ask = useAction(api.assistant.chat.ask);
	const stopAnswer = useMutation(api.assistant.progress.stop);
	const [{ id, turns }, setConversation] = useState(EMPTY);
	const latestOperation = useRef(0);
	const currentUserId = useRef(userId);
	useEffect(() => {
		currentUserId.current = userId;
	}, [userId]);
	const latest = turns.at(-1);
	const isPending = latest !== undefined && !latest.answer && !latest.error && !latest.isStopped;

	async function askAsUser({ files, ...request }: AskRequest) {
		if (currentUserId.current !== userId) throw new ConvexError(OTHER_USER);
		return await ask({ ...request, fileIds: listFileIds(files) });
	}

	async function requestAnswer(request: AskRequest, answeredTurns: Turn[]) {
		const { conversationId, ...turn } = request;
		const finishTurn = (result: Partial<Turn>, savedId = conversationId) => {
			if (readPendingQuestion(userId)?.questionId === turn.questionId) clearPendingQuestion();
			setConversation((current) => {
				const lastTurn = current.turns.at(-1);
				if (lastTurn?.questionId !== turn.questionId) return current;
				return { id: savedId, turns: [...answeredTurns, { ...lastTurn, ...result }] };
			});
		};
		latestOperation.current++;
		savePendingQuestion(userId, { ...request, lastTurnId: answeredTurns.at(-1)?.turnId });
		setConversation({ id: conversationId, turns: [...answeredTurns, turn] });
		try {
			const { conversationId: savedId, ...result } = await retry(() => askAsUser(request), {
				maxTries: MAX_ASK_TRIES,
			});
			finishTurn(result, savedId);
		} catch (error) {
			finishTurn({
				error: getConvexErrorMessage(error, CONNECTION_ERROR),
				isLost: isConnectionError(error),
			});
		}
	}

	function sendQuestion(question: string, files?: AttachedFile[]) {
		const isSameQuestion =
			latest?.question === question &&
			String(listFileIds(latest.files)) === String(listFileIds(files));
		const lostQuestionId = isSameQuestion && latest.isLost && latest.questionId;
		return requestAnswer(
			{ conversationId: id, questionId: lostQuestionId || crypto.randomUUID(), question, files },
			turns.filter(({ answer }) => answer),
		);
	}

	function askNewQuestion(question: string) {
		return requestAnswer({ questionId: crypto.randomUUID(), question }, []);
	}

	async function loadTurns(conversationId?: ConversationId): Promise<Turn[]> {
		if (!conversationId) return [];
		const savedTurns = await convex.query(api.assistant.conversations.turns, { conversationId });
		return savedTurns.map((turn) => ({ ...turn, questionId: crypto.randomUUID() }));
	}

	const resumeQuestion = useEffectEvent(async () => {
		const pendingQuestion = readPendingQuestion(userId);
		if (!pendingQuestion || turns.length > 0) return;
		const { lastTurnId, ...request } = pendingQuestion;
		const { conversationId, question } = request;
		const action = ++latestOperation.current;
		const answeredTurns = await retry(() => loadTurns(conversationId), {
			maxTries: MAX_LOAD_TRIES,
		}).catch((error: unknown) => (isConnectionError(error) ? null : []));
		if (action !== latestOperation.current) return;
		if (!answeredTurns) {
			toast.error(LOAD_ERROR);
			return;
		}
		const lastTurn = answeredTurns.at(-1);
		if (lastTurn?.question !== question || lastTurn.turnId === lastTurnId)
			return await requestAnswer(request, answeredTurns);
		clearPendingQuestion();
		setConversation({ id: conversationId, turns: answeredTurns });
	});
	useEffect(() => {
		if (isAuthenticated) void resumeQuestion();
	}, [isAuthenticated]);

	async function stop() {
		if (!latest || !isPending) return;
		const { questionId } = latest;
		const setStopped = (stopped: boolean) =>
			setConversation((current) => ({
				...current,
				turns: current.turns.map((turn) =>
					turn.questionId === questionId ? { ...turn, isStopped: stopped } : turn,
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

	async function openConversation(conversationId: ConversationId) {
		const action = ++latestOperation.current;
		if (conversationId === id) return;
		const savedTurns = await loadTurns(conversationId);
		if (action !== latestOperation.current) return;
		clearPendingQuestion();
		setConversation({ id: conversationId, turns: savedTurns });
	}

	function startConversation() {
		latestOperation.current++;
		clearPendingQuestion();
		setConversation(EMPTY);
	}

	async function replaceConversation(removal: Promise<unknown>) {
		const action = latestOperation.current;
		await removal;
		if (action === latestOperation.current) startConversation();
	}

	return {
		id,
		turns,
		pending: isPending,
		send: sendQuestion,
		askNewQuestion,
		stop,
		open: openConversation,
		startConversation,
		replaceConversation,
	};
}
