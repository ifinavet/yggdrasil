"use client";
import { api } from "@workspace/backend/convex/api";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { MailReview } from "../mail-review";
import type { Candidate } from "../model";

export function CancelInterviewDialog({
	candidate,
	onClose,
}: Readonly<{
	candidate: Candidate;
	onClose: () => void;
}>) {
	const cancel = useMutation(api.admissions.mutations.cancelInterviewByBoard);
	const { error, run } = useAsyncAction();
	const submit = () =>
		run(
			() =>
				cancel({
					applicationId: candidate._id,
					expectedRevision: candidate.revision,
					idempotencyKey: `cancel-${candidate._id}-${candidate.revision}`,
				}),
			undefined,
			"Kunne ikke avlyse intervjuet.",
		);
	const title = "Avlyse intervjuet?";
	const label = "Bekreft avlysning";
	if (candidate.interview?.publishedAt && candidate.interview.startAt > Date.now())
		return (
			<MailReview
				review={{
					candidates: [candidate],
					kind: "cancel",
					title,
					description: `Intervjuet med ${candidate.name} avlyses. Kandidaten får e-post.`,
					label,
					submit,
				}}
				error={error}
				onClose={onClose}
			/>
		);
	return (
		<ConfirmDialog
			confirmHint="Fjern intervjuet fra planen. Søknaden blir stående."
			open
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			title={title}
			description={`Intervjuet med ${candidate.name} avlyses. Hvis invitasjonen er på vei, kan søkeren få en avlysning på e-post. Kandidaten må planlegges manuelt hvis dere ombestemmer dere.`}
			confirmLabel={label}
			destructive
			error={error}
			onConfirm={submit}
		/>
	);
}
