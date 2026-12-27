"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import { useId, useState } from "react";
import { EntryForm } from "./entry-form";
import { EntrySection } from "./entry-section";
import type { Member } from "./internals/members";

type Group = Doc<"internalGroups">;

const TEXTS = {
	add: "Legg til arbeidsgruppe",
	loading: "Laster arbeidsgrupper…",
	empty: "Ingen arbeidsgrupper er lagt til ennå.",
	remove: "Slett arbeidsgruppe",
	removeDescription: "En arbeidsgruppe som brukes av medlemmer eller søkere kan ikke slettes.",
	removeError: "Kunne ikke slette arbeidsgruppen.",
};

function countMembers(members: readonly Member[], { name }: Group) {
	const count = members.filter(({ group }) => group === name).length;
	return count === 1 ? "1 medlem" : `${count} medlemmer`;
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
			texts={TEXTS}
			entries={groups}
			adding={adding}
			onAddingChange={onAddingChange}
			className="sm:grid-cols-2"
			renderForm={(group, onClose) => <GroupForm group={group} onClose={onClose} />}
			renderDetails={(group) => (
				<>
					<p className="text-sm text-muted-foreground">{countMembers(members, group)}</p>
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
	const nameId = useId();
	const descriptionId = useId();
	const saveGroup = useMutation(api.users.organization.groups.save);
	const [name, setName] = useState(group?.name ?? "");
	const [description, setDescription] = useState(group?.description ?? "");
	const { pending, error, run } = useAsyncAction();

	return (
		<EntryForm
			title={group ? "Rediger arbeidsgruppe" : "Ny arbeidsgruppe"}
			submitLabel={group ? "Lagre" : "Legg til"}
			isSubmitting={pending || !name.trim()}
			onSubmit={() =>
				run(
					() =>
						saveGroup({ groupId: group?._id, name, description, leader: group?.leader ?? null }),
					onClose,
					"Kunne ikke lagre arbeidsgruppen.",
				)
			}
			onClose={onClose}
		>
			<div className="grid gap-2">
				<Label htmlFor={nameId}>Navn</Label>
				<Input
					id={nameId}
					value={name}
					onChange={(event) => setName(event.target.value)}
					maxLength={100}
					required
				/>
			</div>
			<div className="grid gap-2">
				<Label htmlFor={descriptionId}>Beskrivelse</Label>
				<Textarea
					id={descriptionId}
					value={description}
					onChange={(event) => setDescription(event.target.value)}
					maxLength={2000}
				/>
			</div>
			{error && (
				<p role="alert" className="text-sm text-destructive">
					{error}
				</p>
			)}
		</EntryForm>
	);
}
