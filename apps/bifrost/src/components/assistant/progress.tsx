"use client";

import { api } from "@workspace/backend/convex/api";
import { Orb, Thinking } from "@workspace/ui/components/working";
import { useQuery } from "convex/react";
import { useState } from "react";
import { Answer, type AssistantAnswer } from "./answer";
import { formatToolCall, getToolActivity } from "./tool-calls";

const getLatestCall = (draft?: AssistantAnswer) => draft?.toolCalls?.at(-1);

export function ProgressOrb({ questionId }: Readonly<{ questionId: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	return <Orb activity={getToolActivity(getLatestCall(current?.draft))} isOnDark />;
}

export function AnswerProgress({ questionId }: Readonly<{ questionId: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	const [latest, setLatest] = useState(current);
	if (current && current !== latest) setLatest(current);
	const draft = latest?.draft;
	const call = getLatestCall(draft);
	return (
		<div className="grid gap-2.5">
			{draft && <Answer answer={draft} isDraft />}
			{!draft?.text && (
				<Thinking activity={getToolActivity(call)}>
					{call ? formatToolCall(call, "active") : "Tenker"}
				</Thinking>
			)}
		</div>
	);
}
