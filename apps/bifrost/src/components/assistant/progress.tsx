"use client";

import { api } from "@workspace/backend/convex/api";
import { Thinking } from "@workspace/ui/components/working";
import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { Answer } from "./answer";

const ASSUME_DECIDING_AFTER_MS = 6000;

const STAGES = {
	thinking: { label: "Tenker", orb: "breathing" },
	searching: { label: "Leter i dokumentene", orb: "searching" },
	reading: { label: "Leser i dokumentene", orb: "connecting" },
	checking: { label: "Sjekker Bifrost", orb: "solving" },
	deciding: { label: "Bestemmer hva svaret er", orb: "shaping" },
} as const;

function LookupStage({ step, title }: Readonly<{ step: keyof typeof STAGES; title?: string }>) {
	const [deciding, setDeciding] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setDeciding(true), ASSUME_DECIDING_AFTER_MS);
		return () => clearTimeout(timer);
	}, []);
	const { label, orb } = deciding ? STAGES.deciding : STAGES[step];
	return <Thinking state={orb}>{title && !deciding ? `Leser «${title}»` : label}</Thinking>;
}

export function AnswerProgress({ questionId }: Readonly<{ questionId: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	const [latest, setLatest] = useState(current);
	if (current && current !== latest) setLatest(current);
	if (!latest) return <Thinking state={STAGES.thinking.orb}>{STAGES.thinking.label}</Thinking>;
	const { step, title, draft } = latest;
	if (draft) return <Answer answer={draft} isDraft />;
	return <LookupStage key={`${step} ${title}`} step={step} title={title} />;
}
