"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { Trash2 } from "lucide-react";
import { useRunMutation } from "./model";

export function RemoveApplicationButton({
	applicationId,
	companyName,
	className,
}: Readonly<{
	applicationId: Id<"companyApplications">;
	companyName: string;
	className?: string;
}>) {
	const remove = useMutation(api.semesterPlanning.applications.mutations.remove);
	const undoableDelete = useUndoableDelete();
	const { isPending, run } = useRunMutation();

	return (
		<ConfirmButton
			trigger={
				<ActionButton
					hint="Fjern søknaden"
					size="icon-sm"
					variant="ghost"
					disabled={isPending}
					aria-label={`Fjern søknaden fra ${companyName}`}
					className={cn(
						"text-destructive hover:bg-danger-surface hover:text-danger-surface-foreground",
						className,
					)}
				>
					<Trash2 aria-hidden />
				</ActionButton>
			}
			title={`Fjerne søknaden fra ${companyName}?`}
			description="Søknaden, tilbudene og historikken slettes."
			confirmLabel="Fjern søknaden"
			isDestructive
			onConfirm={() =>
				run(() =>
					undoableDelete(`Søknaden fra ${companyName} er fjernet`, () => remove({ applicationId })),
				)
			}
		/>
	);
}
