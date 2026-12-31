"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { type GroupValues, groupSchema } from "@workspace/shared/organization/group";
import { getConvexErrorMessage, pluralize } from "@workspace/shared/utils";
import { TextareaField, TextField } from "@workspace/ui/components/form-fields";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { EntryForm } from "./entry-form";
import { EntrySection } from "./entry-section";
import type { Member } from "./internals/members";

type Group = Doc<"internalGroups">;

const MESSAGES = {
	addLabel: "Legg til arbeidsgruppe",
	loadingMessage: "Laster arbeidsgrupper…",
	emptyMessage: "Ingen arbeidsgrupper er lagt til ennå.",
	removeLabel: "Slett arbeidsgruppe",
	removeDescription: "En arbeidsgruppe som brukes av medlemmer eller søkere kan ikke slettes.",
	removeErrorMessage: "Kunne ikke slette arbeidsgruppen.",
};

function countMembers(members: readonly Member[], { name }: Group) {
	const count = members.filter(({ group }) => group === name).length;
	return pluralize(count, "medlem", "medlemmer");
}

export function InternalGroups({
	members,
	adding,
	onAddingChange,
}: Readonly<{
	members: readonly Member[];
	adding: boolean;
	onAddingChange: (adding: boolean) => void;
}>) {
	const groups = useQuery(api.users.organization.groups.list, {});
	const remove = useMutation(api.users.organization.groups.remove);

	return (
		<EntrySection
			title="Arbeidsgrupper"
			description="Medlemmer og søkere velger blant disse."
			messages={MESSAGES}
			entries={groups}
			isAdding={adding}
			onAddingChange={onAddingChange}
			className="sm:grid-cols-2"
			renderForm={(group, onClose) => <GroupForm group={group} onClose={onClose} />}
			renderDetails={(group) => (
				<>
					<p className="text-sm text-muted-foreground">{countMembers(members, group)}</p>
					{group.email && (
						<p className="text-sm wrap-anywhere text-muted-foreground">{group.email}</p>
					)}
					{group.description && (
						<p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">
							{group.description}
						</p>
					)}
				</>
			)}
			onRemove={({ _id }) => remove({ groupId: _id })}
		/>
	);
}

function GroupForm({ group, onClose }: Readonly<{ group: Group | null; onClose: () => void }>) {
	const save = useMutation(api.users.organization.groups.save);
	const defaultValues: GroupValues = {
		name: group?.name ?? "",
		email: group?.email ?? "",
		description: group?.description ?? "",
	};
	const form = useForm({
		defaultValues,
		validators: { onSubmit: groupSchema },
		onSubmit: async ({ value }) => {
			try {
				await save({ groupId: group?._id, leader: group?.leader ?? null, ...value });
				onClose();
			} catch (error) {
				toast.error("Kunne ikke lagre arbeidsgruppen", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	return (
		<EntryForm
			title={group ? "Rediger arbeidsgruppe" : "Ny arbeidsgruppe"}
			submitLabel={group ? "Lagre" : "Legg til"}
			isSubmitting={isSubmitting}
			onSubmit={form.handleSubmit}
			onClose={onClose}
		>
			<form.Field name="name">{(field) => <TextField field={field} label="Navn" />}</form.Field>
			<form.Field name="email">
				{(field) => (
					<TextField
						field={field}
						label="Gruppens e-post (valgfri)"
						description="Medlemmene i gruppen kan sende e-post fra denne adressen med Spør Odin."
						type="email"
						placeholder="f.eks. web@ifinavet.no"
					/>
				)}
			</form.Field>
			<form.Field name="description">
				{(field) => <TextareaField field={field} label="Beskrivelse" />}
			</form.Field>
		</EntryForm>
	);
}
