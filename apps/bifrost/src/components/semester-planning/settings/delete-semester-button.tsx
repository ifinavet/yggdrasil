"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { semesterName } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { Trash2 } from "lucide-react";
import { useState } from "react";

/**
 * «Slett semester»: deletes the semester with its dates after a confirmation. An open semester must
 * be closed for applications first; the backend also refuses a semester that has applications, and
 * its message is shown.
 */
export function DeleteSemesterButton({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const deleteSemester = useMutation(api.semesterPlanning.semesters.mutations.deleteSemester);
	const undoableDelete = useUndoableDelete();
	const { error, run, clearError } = useAsyncAction();
	const [open, setOpen] = useState(false);
	const name = semesterName(semester.term, semester.year);
	const isOpen = semester.status === "open";

	return (
		<div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 p-3">
			<div className="min-w-0">
				<p className="font-medium text-sm">Slett semester</p>
				<p className="text-muted-foreground text-xs">
					{isOpen
						? "Steng semesteret for søknader før du sletter det"
						: "Sletter datoene. Et semester med søknader kan ikke slettes"}
				</p>
			</div>
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={isOpen}
				onClick={() => {
					clearError();
					setOpen(true);
				}}
			>
				<Trash2 /> Slett
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Slette ${semesterName(semester.term, semester.year, { inSentence: true })}?`}
				description="Semesteret slettes med alle datoer og søknader som venter på bekreftelse på e-post. Arrangementer lagt inn i planen blir liggende."
				confirmLabel={`Slett ${name}`}
				destructive
				error={error}
				onConfirm={() =>
					run(
						() =>
							undoableDelete(`${name} er slettet`, () =>
								deleteSemester({ semesterId: semester._id }),
							),
						undefined,
						"Kunne ikke slette semesteret.",
					)
				}
			/>
		</div>
	);
}
