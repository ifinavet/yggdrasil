"use client";

import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { FileButton } from "@workspace/ui/components/file-button";
import { Note } from "@workspace/ui/components/note";
import { Heading } from "@workspace/ui/components/title";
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

export function ArchiveBox<Result>({
	id,
	title,
	status,
	isEmpty,
	removal,
	importArchive,
	removeArchive,
	renderSummary,
}: Readonly<{
	id: string;
	title: string;
	status: string;
	isEmpty: boolean;
	removal: { label: string; title: string; description: string };
	importArchive: (archive: unknown) => Promise<Result>;
	removeArchive: () => Promise<unknown>;
	renderSummary: (result: Result) => ReactNode;
}>) {
	const [result, setResult] = useState<Result | null>(null);
	const [isRemovalStarted, setRemovalStarted] = useState(false);
	const { pending, error, run } = useAsyncAction();
	const isBusy = pending || (isRemovalStarted && !isEmpty);

	return (
		<section className="grid max-w-2xl gap-4">
			<Box className="grid gap-4 p-4">
				<Heading as="h3">{title}</Heading>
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
								async () => await importArchive(await readArchive(file)),
								(imported) => setResult(() => imported),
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
									<Trash2 /> {removal.label}
								</Button>
							}
							title={removal.title}
							description={removal.description}
							confirmLabel="Fjern alt"
							onConfirm={() =>
								run(removeArchive, () => {
									setResult(null);
									setRemovalStarted(true);
								})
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
			{result && renderSummary(result)}
		</section>
	);
}
