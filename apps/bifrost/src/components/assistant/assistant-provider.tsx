"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { useButtonHidden } from "./button-visibility";
import { useConversation } from "./use-conversation";

type AssistantView = "conversation" | "history" | "reports";

function useAssistantState(isAdmin: boolean) {
	const conversation = useConversation();
	const [isOpen, setIsOpen] = useState(false);
	const [view, setView] = useState<AssistantView>("conversation");
	const [seenQuestionId, setSeenQuestionId] = useState<string>();
	const [isButtonHidden, setButtonHidden] = useButtonHidden();
	const latest = conversation.turns.at(-1);

	function getStatusLabel() {
		if (conversation.pending) return "Jobber med svaret";
		if (!latest || latest.questionId === seenQuestionId) return undefined;
		return latest.error ? "Fikk ikke svar" : "Svaret er klart";
	}

	function ask(question: string) {
		setButtonHidden(false);
		setView("conversation");
		setIsOpen(true);
		void conversation.askNewQuestion(question);
	}

	return {
		conversation,
		ask,
		open: isOpen,
		setOpen: setIsOpen,
		view,
		setView,
		isAdmin,
		isButtonHidden,
		setButtonHidden,
		setSeenId: setSeenQuestionId,
		status: getStatusLabel(),
	};
}

const AssistantContext = createContext<ReturnType<typeof useAssistantState> | null>(null);

export function AssistantProvider({
	isAdmin,
	children,
}: Readonly<{ isAdmin: boolean; children: ReactNode }>) {
	return <AssistantContext value={useAssistantState(isAdmin)}>{children}</AssistantContext>;
}

export function useAssistant() {
	const assistant = useContext(AssistantContext);
	if (!assistant) throw new Error("useAssistant must be used within AssistantProvider");
	return assistant;
}
