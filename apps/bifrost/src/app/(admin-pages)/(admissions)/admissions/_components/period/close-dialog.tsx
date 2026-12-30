"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import type { closeCounts } from "@workspace/shared/admissions";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { useState } from "react";
import { MailReview, type Review } from "../mail-review";

export function CloseDialog({
	open,
	onOpenChange,
	periodId,
	expectedReview,
	counts,
	cancellations,
	unanswered,
	onClosed,
}: Readonly<{
	open: boolean;
	onOpenChange: (open: boolean) => void;
	periodId: Id<"admissionPeriods">;
	expectedReview: string;
	counts: ReturnType<typeof closeCounts>;
	cancellations: Review["candidates"];
	unanswered: Review["candidates"];
	onClosed: () => void;
}>) {
	const close = useMutation(api.admissions.mutations.closePeriod);
	const [confirmed, setConfirmed] = useState(false);
	const { error, run } = useAsyncAction();
	const [preview, setPreview] = useState<Review>();
	const isForceRequired = Object.values(counts).some((count) => count > 0);
	const canClose = !isForceRequired || confirmed;

	function submit() {
		if (!canClose) return Promise.resolve(false);
		return run(
			() => close({ periodId, force: isForceRequired, expectedCounts: counts, expectedReview }),
			onClosed,
			"Opptaket kunne ikke avsluttes.",
		);
	}

	return (
		<>
			<ConfirmDialog
				confirmHint="Avslutt opptaket og slett alle søknader og notater permanent."
				open={open}
				onOpenChange={(nextOpen) => {
					onOpenChange(nextOpen);
					if (!nextOpen) setConfirmed(false);
				}}
				title="Avslutte opptaket?"
				description="Alle søknader, utkast og notater slettes permanent. Ventende tilbud trekkes tilbake og kommende intervjuer avlyses."
				confirmLabel="Bekreft avslutning"
				cancelLabel="Behold opptaket"
				destructive
				disabled={!canClose}
				error={error}
				onConfirm={submit}
			>
				<div className="grid max-h-[36dvh] min-w-0 gap-3 overflow-y-auto text-sm">
					<ul className="grid gap-2 text-sm">
						<li>{counts.undecided} uten vedtak</li>
						<li>{counts.pendingOffers} ventende tilbud</li>
						<li>{counts.futureInterviews} kommende intervju</li>
						<li>{counts.unsentDecisions} usendte beslutninger</li>
					</ul>
					{unanswered.length > 0 && (
						<div className="grid gap-2 wrap-anywhere">
							<strong>Tilbud uten svar ({unanswered.length})</strong>
							<p>
								Det opprettes ingen konto automatisk. Bekreft at søkeren ønsker plass før dere
								eventuelt oppretter konto manuelt. Navnene forsvinner når opptaket avsluttes.
							</p>
							<ul>
								{unanswered.map((row) => (
									<li key={row._id}>{row.name}</li>
								))}
							</ul>
							<a
								className="underline"
								href="/organization#interne"
								target="_blank"
								rel="noreferrer"
							>
								Åpne Organisasjon
							</a>
						</div>
					)}
				</div>
				{cancellations.length > 0 && (
					<ActionButton
						hint="Se e-postene som sendes ved avlysning av publiserte intervjuer."
						type="button"
						variant="outline"
						onClick={() =>
							setPreview({
								kind: "cancel",
								candidates: cancellations,
								title: "Avlysninger ved avslutning",
								description: "Disse e-postene sendes først når du bekrefter avslutningen.",
								label: "Tilbake",
								submit: () => Promise.resolve(true),
							})
						}
					>
						Vis avlysninger
					</ActionButton>
				)}
				{isForceRequired && (
					<div className="flex items-start gap-3 text-sm">
						<Checkbox
							aria-label="Jeg vil avslutte opptaket nå selv om dette ikke er avklart"
							checked={confirmed}
							onCheckedChange={(checked) => setConfirmed(checked === true)}
						/>
						<span>Jeg vil avslutte opptaket nå selv om dette ikke er avklart.</span>
					</div>
				)}
			</ConfirmDialog>
			{preview && <MailReview review={preview} onClose={() => setPreview(undefined)} />}
		</>
	);
}
