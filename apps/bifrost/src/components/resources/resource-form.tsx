"use client";

import { useForm } from "@tanstack/react-form";
import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import {
	LabeledField,
	SelectField,
	SwitchField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useQuery } from "convex/react";
import {
	buildFormSubmitOptions,
	handleFormSubmit,
	PublishActions,
	type SubmitCallbacks,
} from "@/components/common/forms/form-submit-actions";
import { ContentField } from "@/components/common/forms/markdown-editor/content-field";
import { cardIcons, folderNames, isCardIcon } from "@/constants/resource-constants";
import { type ResourceFormValues, resourceSchema } from "@/constants/schemas/resource-form-schema";

const toItems = (names: readonly string[]) =>
	[...new Set(names)].filter(Boolean).map((name) => ({ id: name, label: name }));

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
		...buildFormSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
			tertiary: onTertiarySubmitAction,
		}),
	});

	const { isAuthenticated } = useConvexAuth();
	const resources = useQuery(api.pages.queries.getAllGroupedByTag, isAuthenticated ? {} : "skip");
	const positions = useQuery(api.users.organization.positions.names, isAuthenticated ? {} : "skip");
	const folders =
		resources &&
		toItems([
			...folderNames,
			...resources.groupedByTag.map(({ tag }) => tag),
			...resources.unpublishedResources.map(({ tag }) => tag ?? ""),
		]);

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
							<LabeledField
								field={field}
								label="Mappe"
								description="Bytt mappe for å flytte ressursen. Skriv et nytt navn for å lage en ny."
							>
								{(control) => (
									<SearchSelect
										{...control}
										items={folders}
										value={field.state.value}
										valueLabel={field.state.value || undefined}
										onChange={(folder) => field.handleChange(folder ?? "")}
										onCreate={field.handleChange}
										createLabel={(name) => `Lag mappen «${name}»`}
										placeholder="Velg mappe"
										searchPlaceholder="Søk, eller skriv et nytt navn"
									/>
								)}
							</LabeledField>
						)}
					</form.Field>
				</FieldGroup>

				<FieldGroup className="flex flex-col gap-4 md:flex-row">
					<form.Field name="owner">
						{(field) => (
							<LabeledField
								field={field}
								label="Ansvarlig"
								description="Vervet som holder teksten oppdatert."
							>
								{(control) => (
									<SearchSelect
										{...control}
										items={positions && toItems(positions)}
										value={field.state.value}
										valueLabel={field.state.value || undefined}
										onChange={(position) => field.handleChange(position ?? "")}
										placeholder="Velg verv"
										searchPlaceholder="Søk etter verv"
										clearLabel="Ingen"
									/>
								)}
							</LabeledField>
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
								clearLabel="Samme som mappen"
								onClear={() => field.handleChange("")}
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
								description="Én setning som vises på kortet i oversikten."
								placeholder="F.eks. Hvor du bestiller, hva det koster og hvem som betaler."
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
