"use client";

import { useForm } from "@tanstack/react-form";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import {
	SelectField,
	SwitchField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import {
	formSubmitOptions,
	handleFormSubmit,
	PublishActions,
	type SubmitCallbacks,
} from "@/components/common/forms/form-submit-actions";
import { ContentField } from "@/components/common/forms/markdown-editor/content-field";
import { cardIcons, isCardIcon } from "@/constants/resource-constants";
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
								label="Tema"
								description="Ressurser med samme tema vises sammen."
								placeholder="F.eks. Bedpres"
								className="truncate"
							/>
						)}
					</form.Field>

					<form.Field name="icon">
						{(field) => (
							<SelectField
								field={field}
								label="Ikon"
								description="Vises på kortet i oversikten."
								options={Object.keys(cardIcons)}
								optionLabel={(name) => {
									if (!isCardIcon(name)) return name;
									const { Icon, label } = cardIcons[name];
									return (
										<>
											<Icon className="size-4" /> {label}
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
					<form.Field name="owner">
						{(field) => (
							<TextField
								field={field}
								label="Ansvarlig"
								description="Vervet eller gruppen som holder teksten oppdatert."
								placeholder="F.eks. Økonomiansvarlig"
							/>
						)}
					</form.Field>
					<FieldSeparator />
					<form.Field name="content">
						{(field) => (
							<ContentField
								field={field}
								description="Innholdet til ressursen"
								placeholder="Skriv en helt fantastisk ressurs som alle i Navet kan ha glede av å lese!"
								className="min-h-[50vh]"
							/>
						)}
					</form.Field>
					<form.Field name="favorite">
						{(field) => (
							<SwitchField
								field={field}
								label="Favoritt for alle"
								description="Ligger øverst hos alle som ikke har fjernet stjernen selv."
							/>
						)}
					</form.Field>
					<form.Field name="reviewed">
						{(field) => (
							<SwitchField
								field={field}
								label="Jeg har lest gjennom hele teksten, og den stemmer"
								description="Setter datoen for siste gjennomgang til i dag. La den stå av hvis du bare retter noe lite."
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
