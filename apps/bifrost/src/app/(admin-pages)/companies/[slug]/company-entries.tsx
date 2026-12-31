"use client";

import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Heading } from "@workspace/ui/components/title";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";

export const ENTRY_LINK = "block w-fit max-w-full wrap-anywhere text-primary hover:underline";

export function CompanyEntries<Entry extends { _id: string }>({
	title,
	entries,
	getName,
	renderEntry,
	renderForm,
	remove,
	removeErrorMessage,
}: Readonly<{
	title: string;
	entries: readonly Entry[] | undefined;
	getName: (entry: Entry) => string;
	renderEntry: (entry: Entry) => ReactNode;
	renderForm: (onClose: () => void, entry?: Entry) => ReactNode;
	remove: (entry: Entry) => Promise<{ deletionId: Id<"deletions"> }>;
	removeErrorMessage: string;
}>) {
	const headingId = useId();
	const undoableDelete = useUndoableDelete();
	const [editing, setEditing] = useState<string | null>(null);
	const isAdding = editing === "new";
	const close = () => setEditing(null);

	const handleRemove = (entry: Entry) =>
		undoableDelete(`${getName(entry)} er slettet`, () => remove(entry)).catch((error) =>
			toast.error(getConvexErrorMessage(error, removeErrorMessage)),
		);

	return (
		<section aria-labelledby={headingId} className="mt-8 grid grid-cols-1 gap-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<Heading size="xl" id={headingId}>
					{title}
				</Heading>
				<Button type="button" variant="outline" onClick={() => setEditing("new")}>
					<Plus aria-hidden />
					Legg til
				</Button>
			</div>
			{!entries && (
				<LoadingRegion>
					<ListSkeleton rows={1} />
				</LoadingRegion>
			)}
			{(isAdding || (entries && entries.length > 0)) && (
				<Box as="ul" isDivided>
					{isAdding && <li className="p-4">{renderForm(close)}</li>}
					{entries?.map((entry) =>
						entry._id === editing ? (
							<li key={entry._id} className="p-4">
								{renderForm(close, entry)}
							</li>
						) : (
							<li key={entry._id} className="flex items-start justify-between gap-4 p-4">
								<div className="min-w-0 text-sm">{renderEntry(entry)}</div>
								<div className="flex shrink-0 gap-2">
									<Button
										type="button"
										variant="outline"
										size="icon"
										aria-label={`Rediger ${getName(entry)}`}
										onClick={() => setEditing(entry._id)}
									>
										<Pencil aria-hidden />
									</Button>
									<Button
										type="button"
										variant="outline"
										size="icon"
										aria-label={`Slett ${getName(entry)}`}
										onClick={() => void handleRemove(entry)}
									>
										<Trash2 aria-hidden />
									</Button>
								</div>
							</li>
						),
					)}
				</Box>
			)}
		</section>
	);
}
