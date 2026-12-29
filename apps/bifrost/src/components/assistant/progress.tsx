"use client";

import { api } from "@workspace/backend/convex/api";
import { Orb, Thinking } from "@workspace/ui/components/working";
import { useQuery } from "convex/react";
import { useEffect, useEffectEvent, useState } from "react";
import { Answer } from "./answer";

const LABEL_MS = 2000;
const LABELS_BEFORE_DECIDING = 3;

const STAGES = {
	thinking: { label: "Tenker", activity: "listening" },
	searching: { label: "Leter i dokumentene", activity: "searching" },
	browsing: { label: "Søker på nettet", activity: "searching" },
	reading: { label: "Leser i dokumentene", activity: "searching" },
	checking: { label: "Sjekker Bifrost", activity: "solving" },
	deciding: { label: "Bestemmer hva svaret er", activity: "solving" },
} as const;
type Stage = keyof typeof STAGES;

function StageLabel({ stage, label }: Readonly<{ stage: Stage; label: string }>) {
	const [shown, setShown] = useState({ stage, label, count: 0 });
	const update = useEffectEvent(() =>
		setShown((last) => ({ stage, label, count: last.label === label ? last.count + 1 : 0 })),
	);
	useEffect(() => {
		const timer = setInterval(() => update(), LABEL_MS);
		return () => clearInterval(timer);
	}, []);
	const isDeciding = shown.stage !== "thinking" && shown.count >= LABELS_BEFORE_DECIDING;
	const { activity } = STAGES[isDeciding ? "deciding" : shown.stage];
	return (
		<Thinking activity={activity}>{isDeciding ? STAGES.deciding.label : shown.label}</Thinking>
	);
}

export function ProgressOrb({
	questionId,
	className,
}: Readonly<{ questionId: string; className?: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	return <Orb activity={STAGES[current?.step ?? "thinking"].activity} className={className} />;
}

export function AnswerProgress({ questionId }: Readonly<{ questionId: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	const [latest, setLatest] = useState(current);
	if (current && current !== latest) setLatest(current);
	if (latest?.draft) return <Answer answer={latest.draft} isDraft />;
	const stage = latest?.step ?? "thinking";
	const label = latest?.title ? `Leser «${latest.title}»` : STAGES[stage].label;
	return <StageLabel stage={stage} label={label} />;
}
