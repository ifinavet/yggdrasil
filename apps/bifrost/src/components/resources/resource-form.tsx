"use client";

import { useForm } from "@tanstack/react-form";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import { SelectField, TextareaField, TextField } from "@workspace/ui/components/form-fields";
import {
	formSubmitOptions,
	handleFormSubmit,
	PublishActions,
	type SubmitCallbacks,
} from "@/components/common/forms/form-submit-actions";
import { ContentField } from "@/components/common/forms/markdown-editor/content-field";
import { cardIcons } from "@/constants/resource-constants";
import { type ResourceFormValues, resourceSchema } from "@/constants/schemas/resource-form-schema";

export default function ResourceForm({
	defaultValues,
	onPrimarySubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
}: Readonly<{ defaultValues: ResourceFormValues }> & SubmitCallbacks<ResourceFormValues>) {
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: resourceSchema,
		},
		...formSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
			tertiary: onTertiarySubmitAction,
		}),
	});

	return (
		<form
			onSubmit={(event) => void handleFormSubmit(event, form.handleSubmit)}
			className="space-y-4"
		>
			<FieldSet>
				<FieldGroup className="flex flex-col gap-4 md:flex-row">
					<form.Field name="title">
						{(field) => (
							<TextField
								field={field}
								label="Tittel"
								description="En kort informativ tittel som beskriver ressursen."
								placeholder="Tittel"
								className="truncate"
							/>
						)}
					</form.Field>

					<form.Field name="tag">
						{(field) => (
							<TextField
								field={field}
								label="Tag"
								description="En tag for å grupere ressurser med samme tema eller fokus"
								placeholder="f.eks how-to-bedpress"
								className="truncate"
							/>
						)}
					</form.Field>

					<form.Field name="icon">
						{(field) => (
							<SelectField
								field={field}
								label="Icon"
								description="Velg et icon."
								options={Object.keys(cardIcons)}
								optionLabel={(name) => {
									const Icon = cardIcons[name as keyof typeof cardIcons];
									return (
										<>
											<Icon className="h-4 w-4" />
											<span className="capitalize">{name}</span>
										</>
									);
								}}
								placeholder="Velg ikon"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<FieldGroup>
					<form.Field name="excerpt">
						{(field) => (
							<TextareaField
								field={field}
								label="Sammendrag"
								description="En kort beskrivelse/sammendrag av ressursen"
								placeholder="Et kort beskrivende sammendrag av ressursen"
							/>
						)}
					</form.Field>
					<FieldSeparator />
					<form.Field name="content">
						{(field) => (
							<ContentField
								field={field}
								description="Innholdet til ressursen"
								placeholder="Skriv en helt fantaskisk ressurs som alle i Navet kan ha glede av å lese!"
								className="min-h-[50vh]"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<PublishActions
					className="gap-2"
					isSubmitting={form.state.isSubmitting}
					onSubmitAction={(submitAction) => void form.handleSubmit({ submitAction })}
					canUnpublish={Boolean(onTertiarySubmitAction)}
				/>
			</FieldSet>
		</form>
	);
}
