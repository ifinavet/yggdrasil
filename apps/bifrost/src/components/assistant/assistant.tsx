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
	const { conversation, showsHistory, setShowsHistory } = useAssistant();
	return (
		<>
			<HeaderButton
				label="Tidligere samtaler"
				aria-pressed={showsHistory}
				variant={showsHistory ? "secondary" : "ghost"}
				onClick={() => setShowsHistory(!showsHistory)}
			>
				<HistoryIcon />
			</HeaderButton>
			<HeaderButton
				label="Ny samtale"
				onClick={() => {
					conversation.startNew();
					setShowsHistory(false);
				}}
			>
				<SquarePenIcon />
			</HeaderButton>
		</>
	);
}

export function Assistant() {
	return useAssistant().showsHistory ? <History /> : <ConversationView />;
}
