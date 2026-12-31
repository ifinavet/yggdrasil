"use client";
import { api } from "@workspace/backend/convex/api";
import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { useState } from "react";
import { MailReview } from "../mail-review";
import type { Candidate } from "../model";

const TITLE = "Avlyse intervjuet?";
const LABEL = "Bekreft avlysning";

export function CancelInterviewButton({ candidate }: Readonly<{ candidate: Candidate }>) {
	const cancel = useMutation(api.admissions.mutations.cancelInterviewByBoard);
	const { error, run } = useAsyncAction();
	const [isReviewing, setIsReviewing] = useState(false);
	const submit = (recipient?: string) =>
		run(
			() =>
				cancel({
					applicationId: candidate._id,
					expectedRevision: candidate.revision,
					idempotencyKey: `cancel-${candidate._id}-${candidate.revision}`,
					recipient,
				}),
			undefined,
			"Kunne ikke avlyse intervjuet.",
		);
	const isMailed =
		candidate.interview?.publishedAt !== undefined && candidate.interview.startAt > Date.now();
	const button = (
		<ActionButton
			hint="Se konsekvensene og bekreft før intervjuet avlyses."
			variant="outline"
			onClick={isMailed ? () => setIsReviewing(true) : undefined}
		>
			Avlys intervju
		</ActionButton>
	);

	if (!isMailed)
		return (
			<ConfirmButton
				trigger={button}
				title={TITLE}
				description={`Intervjuet med ${candidate.name} avlyses. Hvis invitasjonen er på vei, kan søkeren få en avlysning på e-post. Kandidaten må planlegges manuelt hvis dere ombestemmer dere.`}
				confirmLabel={LABEL}
				confirmHint="Fjern intervjuet fra planen. Søknaden blir stående."
				isDestructive
				error={error}
				onConfirm={() => submit()}
			/>
		);
	return (
		<>
			{button}
			{isReviewing && (
				<MailReview
					review={{
						candidates: [candidate],
						kind: "cancel",
						title: TITLE,
						description: `Intervjuet med ${candidate.name} avlyses. Kandidaten får e-post.`,
						label: LABEL,
						submit: () => submit(candidate.email),
					}}
					error={error}
					onClose={() => setIsReviewing(false)}
				/>
			)}
		</>
	);
}
