"use client";

import { Assistant, ConversationButtons } from "./assistant";

export function AssistantPage() {
	return (
		<div className="ph-no-capture mx-auto flex h-[calc(100svh-8rem)] min-h-96 w-full max-w-3xl flex-col gap-3">
			<div className="flex justify-end gap-1">
				<ConversationButtons />
			</div>
			<Assistant />
		</div>
	);
}
