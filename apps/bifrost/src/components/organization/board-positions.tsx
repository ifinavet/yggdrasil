"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { type PositionValues, positionSchema } from "@workspace/shared/organization/position";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { TextField } from "@workspace/ui/components/form-fields";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { MoveButtons } from "@/components/common/move-buttons";
import { moveItem } from "@/lib/move-item";
import { EntryForm } from "./entry-form";
import { EntrySection } from "./entry-section";
import type { Member } from "./internals/members";

type Position = Doc<"boardPositions">;

const MESSAGES = {
	addLabel: "Legg til verv",
	loadingMessage: "Laster verv…",
	emptyMessage: "Ingen verv er lagt til ennå.",
	removeLabel: "Slett verv",
	removeDescription: "Et verv som noen har, kan ikke slettes.",
	removeErrorMessage: "Kunne ikke slette vervet.",
};

function formatHolderNames(members: readonly Member[], { name }: Position) {
	const holders = members.filter(({ position }) => position === name);
	return holders.map(({ fullName }) => fullName).join(", ") || "Ledig";
}

export function BoardPositions({
	members,
	isAdding,
	onAddingChange,
}: Readonly<{
	members: readonly Member[];
	isAdding: boolean;
	onAddingChange: (adding: boolean) => void;
}>) {
	const positions = useQuery(api.users.organization.positions.list, {});
	const reorder = useMutation(api.users.organization.positions.reorder);
	const remove = useMutation(api.users.organization.positions.remove);
	const { isPending, run } = useAsyncAction((message) => toast.error(message));

	return (
		<EntrySection
			title="Verv"
			description="Styremedlemmer velger blant disse. Rekkefølgen gjelder også på ifinavet.no."
			messages={MESSAGES}
			entries={positions}
			isAdding={isAdding}
			onAddingChange={onAddingChange}
			renderForm={(position, onClose) => <PositionForm position={position} onClose={onClose} />}
			renderDetails={(position) => (
				<div className="text-sm wrap-anywhere text-muted-foreground">
					<p>{formatHolderNames(members, position)}</p>
					{position.email && <p>{position.email}</p>}
				</div>
			)}
			renderActions={(position, index) =>
				positions && (
					<MoveButtons
						name={position.name}
						isFirst={index === 0}
						isLast={index === positions.length - 1}
						disabled={isPending}
						onMove={(offset) =>
							void run(
								() =>
									reorder({
										positionIds: moveItem(
											positions.map(({ _id }) => _id),
											index,
											offset,
										),
									}),
								undefined,
								"Kunne ikke endre rekkefølgen.",
							)
						}
					/>
				)
			}
			onRemove={({ _id }) => remove({ positionId: _id })}
		/>
	);
}

function PositionForm({
	position,
	onClose,
}: Readonly<{ position: Position | null; onClose: () => void }>) {
	const save = useMutation(api.users.organization.positions.save);
	const defaultValues: PositionValues = {
		name: position?.name ?? "",
		email: position?.email ?? "",
	};
	const form = useForm({
		defaultValues,
		validators: { onSubmit: positionSchema },
		onSubmit: async ({ value }) => {
			try {
				await save({ positionId: position?._id, ...value });
				onClose();
			} catch (error) {
				toast.error("Kunne ikke lagre vervet", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<EntryForm
			title={position ? "Rediger verv" : "Nytt verv"}
			submitLabel={position ? "Lagre" : "Legg til"}
			isSubmitting={isSubmitting}
			onSubmit={form.handleSubmit}
			onClose={onClose}
		>
			<div className="grid gap-4 sm:grid-cols-2">
				<form.Field name="name">
					{(field) => <TextField field={field} label="Navn" placeholder="f.eks. Leder" />}
				</form.Field>
				<form.Field name="email">
					{(field) => (
						<TextField
							field={field}
							label="Verv-e-post (valgfri)"
							type="email"
							placeholder="f.eks. leder@ifinavet.no"
						/>
					)}
				</form.Field>
			</div>
		</EntryForm>
	);
}
