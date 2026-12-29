import { ActionButton } from "@workspace/ui/components/action-button";
import { HistoryIcon, SquarePenIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useAssistant } from "./assistant-provider";
import { ConversationView } from "./conversation-view";
import { History } from "./history";

export function HeaderButton({
	label,
	...props
}: Omit<ComponentProps<typeof ActionButton>, "hint" | "aria-label"> & { label: string }) {
	return <ActionButton hint={label} aria-label={label} variant="ghost" size="icon-sm" {...props} />;
}

export function ConversationButtons() {
	const { conversation, isHistoryOpen, setIsHistoryOpen } = useAssistant();
	return (
		<>
			<HeaderButton
				label="Tidligere samtaler"
				aria-pressed={isHistoryOpen}
				variant={isHistoryOpen ? "secondary" : "ghost"}
				onClick={() => setIsHistoryOpen(!isHistoryOpen)}
			>
				<HistoryIcon />
			</HeaderButton>
			<HeaderButton
				label="Ny samtale"
				onClick={() => {
					conversation.startConversation();
					setIsHistoryOpen(false);
				}}
			>
				<SquarePenIcon />
			</HeaderButton>
		</>
	);
}

export function Assistant() {
	return useAssistant().isHistoryOpen ? <History /> : <ConversationView />;
}
