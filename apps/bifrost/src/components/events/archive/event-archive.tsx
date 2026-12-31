"use client";

import { api } from "@workspace/backend/convex/api";
import { formatCount } from "@workspace/shared/products";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveCard } from "./archive-card";

type ImportResult = FunctionReturnType<typeof api.events.archive.import.importArchive>;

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
	if (!status)
		return (
			<LoadingRegion label="Laster arkivet">
				<CardSkeleton lines={2} />
			</LoadingRegion>
		);
	const { events, companies, feedback } = status;
	const isEmpty = events + companies + feedback === 0;

	return (
		<ArchiveCard
			id="event-archive"
			title="Arrangementer"
			status={
				isEmpty
					? "Ingen arrangementer er hentet fra arkivet."
					: `${formatCount(events)} arrangementer, ${formatCount(companies)} bedrifter og tilbakemeldinger fra ${formatCount(feedback)} arrangementer er hentet fra arkivet.`
			}
			isEmpty={isEmpty}
			selectLabel="Velg arkivfil"
			importArchive={importArchive}
			renderResult={(result) => <ImportSummary result={result} />}
			removal={{
				label: "Fjern arrangementene",
				title: "Fjerne arrangementene fra arkivet?",
				description:
					"Arrangementene, bedriftene og tilbakemeldingene fra arkivet slettes, og du kan ikke angre. Det noen har tatt i bruk, blir stående.",
				confirmLabel: "Fjern alt",
				remove: () => removeArchive({}),
			}}
		/>
	);
}
