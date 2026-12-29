"use client";

import { api } from "@workspace/backend/convex/api";
import { Thinking } from "@workspace/ui/components/working";
import { useQuery } from "convex/react";
import { useEffect, useEffectEvent, useState } from "react";
import { Answer } from "./answer";

const LABEL_MS = 2000;
const LABELS_BEFORE_DECIDING = 3;

const LABELS = {
	thinking: "Tenker",
	searching: "Leter i dokumentene",
	browsing: "Søker på nettet",
	reading: "Leser i dokumentene",
	checking: "Sjekker Bifrost",
	deciding: "Bestemmer hva svaret er",
};

function Stage({ label }: Readonly<{ label: string }>) {
	const [shown, setShown] = useState({ label, count: 0 });
	const update = useEffectEvent(() =>
		setShown((last) => ({ label, count: last.label === label ? last.count + 1 : 0 })),
	);
	useEffect(() => {
		const timer = setInterval(() => update(), LABEL_MS);
		return () => clearInterval(timer);
	}, []);
	const isDeciding = shown.label !== LABELS.thinking && shown.count >= LABELS_BEFORE_DECIDING;
	return <Thinking>{isDeciding ? LABELS.deciding : shown.label}</Thinking>;
}

export function AnswerProgress({ questionId }: Readonly<{ questionId: string }>) {
	const current = useQuery(api.assistant.progress.current, { questionId });
	const [latest, setLatest] = useState(current);
	if (current && current !== latest) setLatest(current);
	if (latest?.draft) return <Answer answer={latest.draft} isDraft />;
	const label = latest?.title ? `Leser «${latest.title}»` : LABELS[latest?.step ?? "thinking"];
	return <Stage label={label} />;
}
