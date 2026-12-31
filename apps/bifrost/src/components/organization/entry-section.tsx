"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

type Entry = Readonly<{ _id: string; name: string }>;

export function EntrySection<T extends Entry>({
	title,
	description,
	messages,
	entries,
	isAdding,
	onAddingChange,
	renderForm,
	renderDetails,
	renderActions,
	onRemove,
	className,
}: Readonly<{
	title: string;
	description: string;
	messages: Readonly<{
		addLabel: string;
		loadingMessage: string;
		emptyMessage: string;
		removeLabel: string;
		removeDescription: string;
		removeErrorMessage: string;
	}>;
	entries: readonly T[] | undefined;
	isAdding: boolean;
	onAddingChange: (adding: boolean) => void;
	renderForm: (entry: T | null, onClose: () => void) => ReactNode;
	renderDetails: (entry: T) => ReactNode;
	renderActions?: (entry: T, index: number) => ReactNode;
	onRemove: (entry: T) => Promise<{ deletionId: Id<"deletions"> } | null>;
	className?: string;
}>) {
	const headingId = useId();
	const undoableDelete = useUndoableDelete();
	const [editingId, setEditingId] = useState<string>();
	const { error, run } = useAsyncAction();

	return (
		<section className="grid gap-4" aria-labelledby={headingId}>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<Heading id={headingId}>{title}</Heading>
					<p className="mt-1 text-sm text-muted-foreground">{description}</p>
				</div>
				<Button onClick={() => onAddingChange(true)}>
					<Plus aria-hidden />
					{messages.addLabel}
				</Button>
			</div>
			{entries === undefined && (
				<LoadingRegion label={messages.loadingMessage}>
					<ListSkeleton />
				</LoadingRegion>
			)}
			{(isAdding || (entries && entries.length > 0)) && (
				<ul className={cn("grid items-start gap-3", className)}>
					{isAdding && (
						<Box as="li" className="p-4">
							{renderForm(null, () => onAddingChange(false))}
						</Box>
					)}
					{entries?.map((entry, index) =>
						entry._id === editingId ? (
							<Box as="li" key={entry._id} className="p-4">
								{renderForm(entry, () => setEditingId(undefined))}
							</Box>
						) : (
							<Box
								as="li"
								tone="plain"
								key={entry._id}
								className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 p-4"
							>
								<div className="min-w-0 flex-1 basis-44">
									<h3 className="font-medium wrap-anywhere">{entry.name}</h3>
									{renderDetails(entry)}
								</div>
								<div className="flex shrink-0 gap-2">
									{renderActions?.(entry, index)}
									<Button
										variant="outline"
										size="icon"
										aria-label={`Rediger ${entry.name}`}
										onClick={() => setEditingId(entry._id)}
									>
										<Pencil aria-hidden />
									</Button>
									<ConfirmButton
										trigger={
											<Button variant="outline" size="icon" aria-label={`Slett ${entry.name}`}>
												<Trash2 aria-hidden />
											</Button>
										}
										title={`Slette ${entry.name}?`}
										description={messages.removeDescription}
										confirmLabel={messages.removeLabel}
										isDestructive
										error={error}
										onConfirm={() =>
											run(
												() => undoableDelete(`${entry.name} er slettet`, () => onRemove(entry)),
												undefined,
												messages.removeErrorMessage,
											)
										}
									/>
								</div>
							</Box>
						),
					)}
				</ul>
			)}
			{entries?.length === 0 && !isAdding && (
				<p className="text-sm text-muted-foreground">{messages.emptyMessage}</p>
			)}
		</section>
	);
}
