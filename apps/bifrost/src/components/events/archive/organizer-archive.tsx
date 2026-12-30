"use client";

import { api } from "@workspace/backend/convex/api";
import { formatCount } from "@workspace/shared/products";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveCard } from "./archive-card";

type OrganizerImportResult = FunctionReturnType<
	typeof api.events.archive.organizers.importOrganizers
>;

function OrganizerImportSummary({ result }: Readonly<{ result: OrganizerImportResult }>) {
	const { linked, kept, unlinked, missing, members, unknownMembers, nameMatches, unsureMembers } =
		result;
	return (
		<Note tone={missing.length + unsureMembers.length > 0 ? "warn" : "ok"} role="status">
			La til ansvarlige på {formatCount(linked)} arrangementer. {formatCount(kept)} hadde ansvarlige
			fra før, og {formatCount(unlinked)} fikk ingen fordi ingen av personene kunne kobles til en
			bruker. Fant {formatCount(members)} personer i Bifrost, mens {formatCount(unknownMembers)}{" "}
			ikke har bruker.
			{nameMatches.length > 0 && ` Koblet på fullt navn, ikke e-post: ${nameMatches.join(", ")}.`}
			{unsureMembers.length > 0 && ` Usikre personer er utelatt: ${unsureMembers.join(", ")}.`}
			{missing.length > 0 && ` Fant ikke arrangementet til: ${missing.join(", ")}.`}
		</Note>
	);
}

export function OrganizerArchive() {
	const linkedEventCount = useQuery(api.events.archive.organizers.countLinkedEvents);
	const importOrganizers = useAction(api.events.archive.organizers.importOrganizers);
	const removeOrganizers = useMutation(api.events.archive.organizers.removeOrganizers);
	if (linkedEventCount === undefined)
		return (
			<LoadingRegion label="Laster ansvarlige">
				<CardSkeleton lines={2} />
			</LoadingRegion>
		);
	const isEmpty = linkedEventCount === 0;

	return (
		<ArchiveCard
			id="organizer-archive"
			title="Ansvarlige"
			status={
				isEmpty
					? "Ingen arrangementer fra arkivet har ansvarlige."
					: `${formatCount(linkedEventCount)} arrangementer fra arkivet har ansvarlige.`
			}
			isEmpty={isEmpty}
			selectLabel="Velg fil med ansvarlige"
			importArchive={importOrganizers}
			renderResult={(result) => <OrganizerImportSummary result={result} />}
			removal={{
				label: "Fjern ansvarlige",
				title: "Fjerne ansvarlige fra arkivet?",
				description:
					"Arrangementene blir stående, og du kan hente de ansvarlige på nytt fra filen.",
				confirmLabel: "Fjern ansvarlige",
				remove: () => removeOrganizers({}),
			}}
		/>
	);
}
