"use client";

import { Assistant, ConversationButtons } from "./assistant";

export function AssistantPage() {
	return (
		<div className="ph-no-capture -mx-4 flex h-[calc(100svh-7.25rem)] min-h-96 flex-col gap-3 [--gutter:max(1rem,calc(50%-24rem))] md:h-[calc(100svh-8.25rem)]">
			<div className="flex justify-end gap-1 px-(--gutter)">
				<ConversationButtons />
			</div>
			<Assistant />
		</div>
	);
}
