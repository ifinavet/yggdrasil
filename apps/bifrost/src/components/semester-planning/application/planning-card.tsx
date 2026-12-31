"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { MAX_HELPERS, MAX_INTERNAL_NOTES_LENGTH } from "@workspace/shared/semester/limits";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { TextareaField } from "@workspace/ui/components/form-fields";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { useMutation } from "convex/react";
import { z } from "zod";
import InternalMemberSelect from "@/components/common/forms/internal-member-select";
import { FoodItemSelect } from "@/components/events/food/food-item-select";
import { type Application, useRunMutation } from "./model";

const note = z
	.string()
	.max(MAX_INTERNAL_NOTES_LENGTH, `Notatene kan ha høyst ${MAX_INTERNAL_NOTES_LENGTH} tegn.`);
const notesSchema = z.object({ room: note, internalNotes: note });
type NoteField = keyof z.infer<typeof notesSchema>;

const NOTE_FIELDS: { name: NoteField; label: string; rows: number }[] = [
	{ name: "room", label: "Rom", rows: 2 },
	{ name: "internalNotes", label: "Interne notater", rows: 3 },
];

export function PlanningCard({ application }: Readonly<{ application: Application }>) {
	const update = useMutation(api.semesterPlanning.applications.mutations.updatePlanningDetails);
	const { isPending, run } = useRunMutation();
	const save = (changes: Omit<Parameters<typeof update>[0], "applicationId">) =>
		run(() => update({ applicationId: application._id, ...changes }));

	const helpers = application.helperUserIds ?? [];
	const team = [application.responsibleUserId, application.orgResponsibleUserId, ...helpers];
	const buildTeammateIds = (userId: Id<"users"> | undefined) =>
		new Set(team.filter((member): member is Id<"users"> => !!member && member !== userId));
	const saved = {
		room: application.room ?? "",
		internalNotes: application.internalNotes ?? "",
	};
	const form = useForm({ defaultValues: saved, validators: { onChange: notesSchema } });
	const saveNote = (name: NoteField) => {
		const value = form.getFieldValue(name);
		if (value.trim() === saved[name].trim() || !form.getFieldMeta(name)?.isValid) return;
		void save({ [name]: value });
	};

	return (
		<Panel title="Ansvarlige fra Navet">
			<PanelBody>
				<div className="grid gap-3">
					<TeamMember
						id="planning-responsible"
						label="Kontaktperson fra Navet"
						clearLabel="Ingen kontaktperson"
						value={application.responsibleUserId}
						exclude={buildTeammateIds(application.responsibleUserId)}
						disabled={isPending}
						onChange={(responsibleUserId) => void save({ responsibleUserId })}
					/>
					{Array.from({ length: Math.max(MAX_HELPERS, helpers.length) }, (_, slot) => (
						<TeamMember
							key={slot}
							id={`planning-helper-${slot}`}
							label={`Medhjelper ${slot + 1}`}
							clearLabel="Ingen medhjelper"
							value={helpers[slot]}
							exclude={buildTeammateIds(helpers[slot])}
							disabled={isPending || (slot > 0 && helpers.length < slot)}
							onChange={(userId) => {
								const next = [...helpers];
								if (userId) next[slot] = userId;
								else next.splice(slot, 1);
								void save({ helperUserIds: next });
							}}
						/>
					))}
					<TeamMember
						id="planning-org-responsible"
						label="Org-ansvarlig"
						clearLabel="Ingen org-ansvarlig"
						value={application.orgResponsibleUserId}
						exclude={buildTeammateIds(application.orgResponsibleUserId)}
						disabled={isPending}
						onChange={(orgResponsibleUserId) => void save({ orgResponsibleUserId })}
					/>
					<Field>
						<FieldLabel htmlFor="planning-food">Mat</FieldLabel>
						<FoodItemSelect
							id="planning-food"
							value={application.foodItem}
							onChange={(foodItem) => void save({ foodItem })}
							allowCreate
						/>
					</Field>
					{NOTE_FIELDS.map(({ name, label, rows }) => (
						<form.Field key={name} name={name} listeners={{ onBlur: () => saveNote(name) }}>
							{(field) => <TextareaField field={field} label={label} rows={rows} />}
						</form.Field>
					))}
				</div>
			</PanelBody>
		</Panel>
	);
}

function TeamMember({
	id,
	label,
	clearLabel,
	value,
	exclude,
	disabled,
	onChange,
}: Readonly<{
	id: string;
	label: string;
	clearLabel: string;
	value: Id<"users"> | undefined;
	exclude: ReadonlySet<string>;
	disabled: boolean;
	onChange: (userId: Id<"users"> | null) => void;
}>) {
	return (
		<Field>
			<FieldLabel id={`${id}-label`}>{label}</FieldLabel>
			<InternalMemberSelect
				aria-labelledby={`${id}-label`}
				value={value ?? null}
				exclude={exclude}
				clearLabel={clearLabel}
				disabled={disabled}
				className="sm:w-full"
				onChange={onChange}
				onClear={() => onChange(null)}
			/>
		</Field>
	);
}
