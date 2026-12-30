"use client";

import { api } from "@workspace/backend/convex/api";
import { formatCount } from "@workspace/shared/products";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ArchiveCard } from "./archive-card";

type PriceImportResult = FunctionReturnType<typeof api.events.archive.prices.importPrices>;

function PriceImportSummary({ result }: Readonly<{ result: PriceImportResult }>) {
	const { priced, kept, missing } = result;
	return (
		<Note tone={missing.length > 0 ? "warn" : "ok"} role="status">
			La til pris og produkt på {formatCount(priced)} arrangementer. {formatCount(kept)} hadde det
			fra før.
			{missing.length > 0 && ` Fant ikke arrangementet til: ${missing.join(", ")}.`}
		</Note>
	);
}

export function PriceArchive() {
	const pricedEventCount = useQuery(api.events.archive.prices.countPricedEvents);
	const importPrices = useAction(api.events.archive.prices.importPrices);
	const removePrices = useMutation(api.events.archive.prices.removePrices);
	if (pricedEventCount === undefined)
		return (
			<LoadingRegion label="Laster priser">
				<CardSkeleton lines={2} />
			</LoadingRegion>
		);
	const isEmpty = pricedEventCount === 0;

	return (
		<ArchiveCard
			id="price-archive"
			title="Priser og produkter"
			status={
				isEmpty
					? "Ingen arrangementer fra arkivet har pris."
					: `${formatCount(pricedEventCount)} arrangementer fra arkivet har pris og produkt.`
			}
			isEmpty={isEmpty}
			selectLabel="Velg fil med priser"
			importArchive={importPrices}
			renderResult={(result) => <PriceImportSummary result={result} />}
			removal={{
				label: "Fjern priser",
				title: "Fjerne prisene fra arkivet?",
				description: "Arrangementene blir stående, og du kan hente prisene på nytt fra filen.",
				confirmLabel: "Fjern priser",
				remove: () => removePrices({}),
			}}
		/>
	);
}
