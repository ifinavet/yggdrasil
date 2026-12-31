"use client";

import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

export type RoundDirection = "next" | "previous";
export type RoundReview = { description: string; submit: () => Promise<boolean> };

export function RoundButton({
	direction,
	disabled,
	hasHiddenCandidates,
	error,
	buildReview,
}: Readonly<{
	direction: RoundDirection;
	disabled: boolean;
	hasHiddenCandidates: boolean;
	error: string;
	buildReview: () => RoundReview;
}>) {
	const [review, setReview] = useState<RoundReview>();
	const isPrevious = direction === "previous";
	const button = (
		<ActionButton
			hint={
				isPrevious
					? "Gjenopprett utvalget fra forrige runde."
					: "Gå videre med de valgte. Resten under vurdering får avslag uten at det sendes e-post."
			}
			variant={isPrevious ? "outline" : "default"}
			disabled={disabled}
			onClick={() => {
				const currentReview = buildReview();
				if (hasHiddenCandidates) setReview(currentReview);
				else void currentReview.submit();
			}}
		>
			{isPrevious && <ChevronLeft />}
			{isPrevious ? "Forrige runde" : "Neste runde"}
			{!isPrevious && <ChevronRight />}
		</ActionButton>
	);

	if (!hasHiddenCandidates) return button;
	return (
		<ConfirmButton
			trigger={button}
			title="Bytte runde for alle kandidatene?"
			description={review?.description}
			confirmLabel="Gå videre"
			confirmHint="Endre utvalget for alle kandidatene uten å sende e-post."
			error={error}
			onConfirm={() => review?.submit()}
		/>
	);
}
