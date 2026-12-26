"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation } from "convex/react";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useRunMutation } from "./model";

/**
 * Removes an archived («Arkivert») application, after asking, so it no longer clutters «Fordeling»
 * and «Søknader». Shown only for deleted applications; the backend refuses the rest.
 * A table row around it ignores clicks on the button and in the dialog (see `isRowClick`).
 */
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
	const { pending, run } = useRunMutation();
	const [open, setOpen] = useState(false);

	return (
		<>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon-sm"
						variant="ghost"
						disabled={pending}
						onClick={() => setOpen(true)}
						aria-label={`Fjern søknaden fra ${companyName}`}
						className={cn(
							"text-destructive hover:bg-destructive/10 hover:text-destructive",
							className,
						)}
					>
						<Trash2 aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent className="text-primary-foreground">Fjern søknaden</TooltipContent>
			</Tooltip>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Fjerne søknaden fra ${companyName}?`}
				description="Søknaden, tilbudene og historikken slettes."
				confirmLabel="Fjern søknaden"
				destructive
				onConfirm={() =>
					run(() =>
						undoableDelete(`Søknaden fra ${companyName} er fjernet`, () =>
							remove({ applicationId }),
						),
					)
				}
			/>
		</>
	);
}
