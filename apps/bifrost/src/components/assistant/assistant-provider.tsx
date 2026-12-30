"use client";

import { createContext, type ReactNode, useContext, useState } from "react";
import { useConversation } from "./use-conversation";

type AssistantView = "conversation" | "history" | "reports";

function useAssistantState(isAdmin: boolean) {
	const conversation = useConversation();
	const [open, setOpen] = useState(false);
	const [view, setView] = useState<AssistantView>("conversation");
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
		view,
		setView,
		isAdmin,
		setSeenId,
		status: getStatus(),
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
