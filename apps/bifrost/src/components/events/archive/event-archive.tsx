"use client";

import { api } from "@workspace/backend/convex/api";
import { formatCount } from "@workspace/shared/products";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { FileButton } from "@workspace/ui/components/file-button";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { Trash2 } from "lucide-react";
import { useState } from "react";

type ImportResult = FunctionReturnType<typeof api.events.archive.import.importArchive>;

async function readArchive(file: File): Promise<unknown> {
	const text = await file.text();
	try {
		return JSON.parse(text);
	} catch {
		throw new ConvexError("Filen er ikke gyldig JSON.");
	}
}

function ImportSummary({ result }: Readonly<{ result: ImportResult }>) {
	const { added, attached, kept, missing } = result;
	return (
		<Note tone={missing.length > 0 ? "warn" : "ok"} role="status">
			La til {formatCount(added)} arrangementer og {formatCount(attached)} tilbakemeldinger på
			arrangementer som fantes fra før. {formatCount(kept)} var inne allerede.
			{missing.length > 0 && ` Fant ikke arrangementet til: ${missing.join(", ")}.`}
		</Note>
	);
}

export function EventArchive() {
	const status = useQuery(api.events.archive.helper.getStatus);
	const importArchive = useAction(api.events.archive.import.importArchive);
	const removeArchive = useMutation(api.events.archive.remove.removeArchive);
	const [result, setResult] = useState<ImportResult | null>(null);
	const [isRemovalStarted, setRemovalStarted] = useState(false);
	const { pending, error, run } = useAsyncAction();
	if (!status)
		return (
			<LoadingRegion label="Laster arkivet">
				<CardSkeleton lines={2} />
			</LoadingRegion>
		);
	const { events, companies, feedback } = status;
	const isEmpty = events + companies + feedback === 0;
	const isBusy = pending || (isRemovalStarted && !isEmpty);

	return (
		<div className="grid max-w-2xl gap-4">
			<Box className="grid gap-4 p-4">
				<p>
					{isEmpty
						? "Ingen arrangementer er hentet fra arkivet."
						: `${formatCount(events)} arrangementer, ${formatCount(companies)} bedrifter og tilbakemeldinger fra ${formatCount(feedback)} arrangementer er hentet fra arkivet.`}
				</p>
				<div className="flex flex-wrap gap-2">
					<FileButton
						id="event-archive"
						accept="application/json"
						disabled={isBusy}
						onSelect={(file) => {
							setResult(null);
							setRemovalStarted(false);
							void run(
								async () => await importArchive({ archive: await readArchive(file) }),
								setResult,
								"Kunne ikke hente alt fra filen. Velg den på nytt for å fortsette.",
							);
						}}
					>
						{pending ? "Henter …" : "Velg arkivfil"}
					</FileButton>
					{!isEmpty && (
						<ConfirmButton
							trigger={
								<Button type="button" variant="ghost" size="sm" disabled={isBusy}>
									<Trash2 /> Fjern alt fra arkivet
								</Button>
							}
							title="Fjerne alt fra arkivet?"
							description="Arrangementene, bedriftene og tilbakemeldingene fra arkivet slettes, og du kan ikke angre. Det noen har tatt i bruk, blir stående."
							confirmLabel="Fjern alt"
							onConfirm={() =>
								run(
									() => removeArchive({}),
									() => {
										setResult(null);
										setRemovalStarted(true);
									},
								)
							}
						/>
					)}
				</div>
			</Box>
			{error && (
				<Note tone="bad" role="alert">
					{error}
				</Note>
			)}
			{result && <ImportSummary result={result} />}
		</div>
	);
}
