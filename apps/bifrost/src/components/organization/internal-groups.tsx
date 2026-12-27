"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Textarea } from "@workspace/ui/components/textarea";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation, useQuery } from "convex/react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { EntryForm } from "./entry-form";
import type { Member } from "./internals/members";

type Group = Doc<"internalGroups">;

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
	const removeGroup = useMutation(api.users.organization.groups.remove);
	const undoableDelete = useUndoableDelete();
	const [removing, setRemoving] = useState<Group | null>(null);
	const [editingId, setEditingId] = useState<Group["_id"]>();
	const { error, run, clearError } = useAsyncAction();

	return (
		<section className="grid gap-4" aria-labelledby="internal-groups-heading">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 id="internal-groups-heading" className="text-2xl font-semibold tracking-tight">
						Arbeidsgrupper
					</h2>
					<p className="mt-1 text-sm text-muted-foreground">
						Medlemmer og søkere velger blant disse.
					</p>
				</div>
				<Button onClick={() => onAddingChange(true)}>
					<Plus aria-hidden />
					Legg til arbeidsgruppe
				</Button>
			</div>
			{groups === undefined && <output>Laster arbeidsgrupper…</output>}
			{(adding || (groups && groups.length > 0)) && (
				<ul className="grid items-start gap-3 sm:grid-cols-2">
					{adding && (
						<li className="rounded-lg border bg-card p-4">
							<GroupForm group={null} onClose={() => onAddingChange(false)} />
						</li>
					)}
					{groups?.map((group) =>
						group._id === editingId ? (
							<li key={group._id} className="rounded-lg border bg-card p-4">
								<GroupForm group={group} onClose={() => setEditingId(undefined)} />
							</li>
						) : (
							<li
								key={group._id}
								className="flex items-start justify-between gap-4 rounded-lg border p-4"
							>
								<div className="min-w-0">
									<h3 className="font-medium">{group.name}</h3>
									<p className="text-sm text-muted-foreground">{countMembers(members, group)}</p>
									{group.description && (
										<p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">
											{group.description}
										</p>
									)}
								</div>
								<div className="flex shrink-0 gap-2">
									<Button
										variant="outline"
										size="icon"
										aria-label={`Rediger ${group.name}`}
										onClick={() => setEditingId(group._id)}
									>
										<Pencil aria-hidden />
									</Button>
									<Button
										variant="outline"
										size="icon"
										aria-label={`Slett ${group.name}`}
										onClick={() => {
											clearError();
											setRemoving(group);
										}}
									>
										<Trash2 aria-hidden />
									</Button>
								</div>
							</li>
						),
					)}
				</ul>
			)}
			{groups?.length === 0 && !adding && (
				<p className="text-sm text-muted-foreground">Ingen arbeidsgrupper er lagt til ennå.</p>
			)}
			<ConfirmDialog
				open={Boolean(removing)}
				onOpenChange={(open) => {
					if (!open) setRemoving(null);
				}}
				title={`Slette ${removing?.name}?`}
				description="En arbeidsgruppe som brukes av medlemmer eller søkere kan ikke slettes."
				confirmLabel="Slett arbeidsgruppe"
				destructive
				error={error}
				onConfirm={() =>
					removing
						? run(
								() =>
									undoableDelete(`${removing.name} er slettet`, () =>
										removeGroup({ groupId: removing._id }),
									),
								undefined,
								"Kunne ikke slette arbeidsgruppen.",
							)
						: Promise.resolve(false)
				}
			/>
		</section>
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
