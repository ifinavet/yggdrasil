"use client";

import { api } from "@workspace/backend/convex/api";
import { formatCount } from "@workspace/shared/products";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useAction, useMutation, useQuery } from "convex/react";
import { ArchiveCard } from "./archive-card";

export function ListingArchive() {
	const status = useQuery(api.events.archive.listings.getStatus);
	const importListings = useAction(api.events.archive.listings.importListings);
	const removeListings = useMutation(api.events.archive.remove.removeListings);
	if (!status)
		return (
			<LoadingRegion label="Laster stillingsannonsene">
				<CardSkeleton lines={2} />
			</LoadingRegion>
		);
	const { listings, companies } = status;
	const isEmpty = listings + companies === 0;

	return (
		<ArchiveCard
			id="listing-archive"
			title="Stillingsannonser"
			status={
				isEmpty
					? "Ingen stillingsannonser er hentet fra arkivet."
					: `${formatCount(listings)} stillingsannonser og ${formatCount(companies)} bedrifter er hentet fra arkivet.`
			}
			isEmpty={isEmpty}
			selectLabel="Velg arkivfil"
			importArchive={importListings}
			renderResult={({ added, kept }) => (
				<Note tone="ok" role="status">
					La til {formatCount(added)} stillingsannonser. {formatCount(kept)} var inne allerede.
				</Note>
			)}
			removal={{
				label: "Fjern annonsene",
				title: "Fjerne annonsene fra arkivet?",
				description:
					"Annonsene og bedriftene som kom med dem, slettes, og du kan ikke angre. Bedrifter noen har tatt i bruk, blir stående.",
				confirmLabel: "Fjern alt",
				remove: () => removeListings({}),
			}}
		/>
	);
}
