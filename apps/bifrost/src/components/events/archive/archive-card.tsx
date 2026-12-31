"use client";

import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { FileButton } from "@workspace/ui/components/file-button";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { ConvexError } from "convex/values";
import { Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";

async function readArchive(file: File): Promise<unknown> {
	const text = await file.text();
	try {
		return JSON.parse(text);
	} catch {
		throw new ConvexError("Filen er ikke gyldig JSON.");
	}
}

export const formatMissingEvents = (keys: readonly string[]) =>
	keys.length > 0 && ` Fant ikke arrangementet til: ${keys.join(", ")}.`;

export function ArchiveSkeleton({ label }: Readonly<{ label: string }>) {
	return (
		<LoadingRegion label={label}>
			<CardSkeleton lines={2} />
		</LoadingRegion>
	);
}

export function ArchiveCard<Result>({
	id,
	title,
	status,
	isEmpty,
	selectLabel,
	importArchive,
	renderResult,
	removal,
}: Readonly<{
	id: string;
	title: string;
	status: string;
	isEmpty: boolean;
	selectLabel: string;
	importArchive: (args: { archive: unknown }) => Promise<Result>;
	renderResult: (result: Result) => ReactNode;
	removal: Readonly<{
		label: string;
		title: string;
		description: string;
		confirmLabel: string;
		remove: () => Promise<unknown>;
	}>;
}>) {
	const [result, setResult] = useState<Result | null>(null);
	const [isRemovalStarted, setRemovalStarted] = useState(false);
	const { isPending, error, run } = useAsyncAction();
	const isBusy = isPending || (isRemovalStarted && !isEmpty);

	return (
		<div className="grid max-w-2xl gap-4">
			<Panel title={title}>
				<PanelBody className="grid gap-4">
					<p>{status}</p>
					<div className="flex flex-wrap gap-2">
						<FileButton
							id={id}
							accept="application/json"
							disabled={isBusy}
							onSelect={(file) => {
								setResult(null);
								setRemovalStarted(false);
								void run(
									async () => await importArchive({ archive: await readArchive(file) }),
									(imported) => setResult(() => imported),
									"Kunne ikke hente alt fra filen. Velg den på nytt for å fortsette.",
								);
							}}
						>
							{isPending ? "Henter …" : selectLabel}
						</FileButton>
						{!isEmpty && (
							<ConfirmButton
								trigger={
									<Button type="button" variant="ghost" size="sm" disabled={isBusy}>
										<Trash2 /> {removal.label}
									</Button>
								}
								title={removal.title}
								description={removal.description}
								confirmLabel={removal.confirmLabel}
								onConfirm={() =>
									run(removal.remove, () => {
										setResult(null);
										setRemovalStarted(true);
									})
								}
							/>
						)}
					</div>
				</PanelBody>
			</Panel>
			{error && (
				<Note tone="bad" role="alert">
					{error}
				</Note>
			)}
			{result !== null && renderResult(result)}
		</div>
	);
}
