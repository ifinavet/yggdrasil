import { ActionButton } from "@workspace/ui/components/action-button";
import { FlagIcon, HistoryIcon, SquarePenIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { AssistantReports } from "@/components/assistant-reports/assistant-reports";
import { useAssistant } from "./assistant-provider";
import { ConversationView } from "./conversation-view";
import { History } from "./history";
import { usePreloadSuggestions } from "./use-suggestions";

export function HeaderButton({
	label,
	...props
}: Omit<ComponentProps<typeof ActionButton>, "hint" | "aria-label"> & { label: string }) {
	return <ActionButton hint={label} aria-label={label} variant="ghost" size="icon-sm" {...props} />;
}

function ViewButton({
	target,
	label,
	children,
}: Readonly<{ target: "history" | "reports"; label: string; children: ReactNode }>) {
	const { view, setView } = useAssistant();
	const isShown = view === target;
	return (
		<HeaderButton
			label={label}
			aria-pressed={isShown}
			variant={isShown ? "secondary" : "ghost"}
			onClick={() => setView(isShown ? "conversation" : target)}
		>
			{children}
		</HeaderButton>
	);
}

export function ConversationButtons() {
	const { conversation, setView, isAdmin } = useAssistant();
	const preloadSuggestions = usePreloadSuggestions();
	return (
		<>
			{isAdmin && (
				<ViewButton target="reports" label="Meldte feil">
					<FlagIcon />
				</ViewButton>
			)}
			<ViewButton target="history" label="Tidligere samtaler">
				<HistoryIcon />
			</ViewButton>
			<HeaderButton
				label="Ny samtale"
				onPointerEnter={preloadSuggestions}
				onFocus={preloadSuggestions}
				onClick={() => {
					conversation.startConversation();
					setView("conversation");
				}}
			>
				<SquarePenIcon />
			</HeaderButton>
		</>
	);
}

export function Assistant() {
	const { view } = useAssistant();
	if (view === "history") return <History />;
	if (view === "reports") return <AssistantReports />;
	return <ConversationView />;
}
