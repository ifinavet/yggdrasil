"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { useConversation } from "./use-conversation";

function useAssistantState() {
	const conversation = useConversation();
	const [open, setOpen] = useState(false);
	const [isHistoryOpen, setIsHistoryOpen] = useState(false);
	const [seenId, setSeenId] = useState<string>();
	const latest = conversation.turns.at(-1);

	function getStatus() {
		if (conversation.pending) return "Jobber med svaret";
		if (!latest || latest.questionId === seenId) return undefined;
		return latest.error ? "Fikk ikke svar" : "Svaret er klart";
	}

	return {
		conversation,
		open,
		setOpen,
		isHistoryOpen,
		setIsHistoryOpen,
		setSeenId,
		status: getStatus(),
	};
}

const AssistantContext = createContext<ReturnType<typeof useAssistantState> | null>(null);

export function AssistantProvider({ children }: Readonly<{ children: ReactNode }>) {
	return <AssistantContext value={useAssistantState()}>{children}</AssistantContext>;
}

export function useAssistant() {
	const assistant = useContext(AssistantContext);
	if (!assistant) throw new Error("useAssistant must be used within AssistantProvider");
	return assistant;
}
