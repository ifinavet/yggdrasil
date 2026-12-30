"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import {
	type JobListingOrderSettings,
	jobListingOrderSettingsSchema,
} from "@workspace/shared/job-listing-orders";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@workspace/ui/components/field";
import {
	FormFieldError,
	isFieldInvalid,
	NumberField,
	SwitchField,
	TextareaField,
} from "@workspace/ui/components/form-fields";
import { Input } from "@workspace/ui/components/input";
import { FormSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { useMutation, useQuery } from "convex/react";
import { PlusIcon, TrashIcon } from "lucide-react";
import { toast } from "sonner";

export function JobListingOrderSettingsPanel() {
	const settings = useQuery(api.jobListingOrders.settings.current, {});
	if (!settings) {
		return (
			<LoadingRegion label="Henter innstillinger" className="max-w-2xl">
				<FormSkeleton fields={5} />
			</LoadingRegion>
		);
	}
	return <JobListingOrderSettingsForm settings={settings} />;
}

function JobListingOrderSettingsForm({
	settings,
}: Readonly<{ settings: JobListingOrderSettings }>) {
	const save = useMutation(api.jobListingOrders.settings.save);
	const form = useForm({
		defaultValues: settings,
		validators: { onSubmit: jobListingOrderSettingsSchema },
		onSubmit: async ({ value }) => {
			try {
				await save({ settings: jobListingOrderSettingsSchema.parse(value) });
				toast.success("Innstillinger lagret");
			} catch (error) {
				toast.error(getConvexErrorMessage(error, "Kunne ikke lagre innstillingene. Prøv igjen."));
			}
		},
	});

	return (
		<form
			className="flex max-w-2xl flex-col gap-8"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<FieldGroup>
				<form.Field name="open">
					{(field) => (
						<SwitchField
							field={field}
							label="Ta imot bestillinger"
							description="Når skjemaet er stengt, kan bedrifter ikke sende inn nye bestillinger."
						/>
					)}
				</form.Field>

				<form.Field name="intro">
					{(field) => <TextareaField field={field} label="Tekst øverst i skjemaet" rows={4} />}
				</form.Field>

				<div className="grid gap-6 sm:grid-cols-2">
					<form.Field name="titleMaxLength">
						{(field) => <NumberField field={field} label="Maks tegn i tittelen" />}
					</form.Field>
					<form.Field name="teaserMaxLength">
						{(field) => <NumberField field={field} label="Maks tegn i introen" />}
					</form.Field>
				</div>

				<form.Field name="jobTypes" mode="array">
					{(typesField) => (
						<Field data-invalid={isFieldInvalid(typesField)}>
							<FieldLabel>Ansettelsesformer</FieldLabel>
							<ul className="flex flex-col gap-2">
								{typesField.state.value.map((_, index) => (
									<form.Field key={`jobType-${index.toString()}`} name={`jobTypes[${index}]`}>
										{(field) => (
											<li className="flex flex-col gap-1">
												<div className="flex gap-2">
													<Input
														aria-label={`Ansettelsesform ${index + 1}`}
														value={field.state.value}
														onChange={(event) => field.handleChange(event.target.value)}
														onBlur={field.handleBlur}
														aria-invalid={isFieldInvalid(field)}
													/>
													<Button
														type="button"
														variant="ghost"
														size="icon"
														aria-label={`Fjern ${field.state.value}`}
														onClick={() => typesField.removeValue(index)}
													>
														<TrashIcon />
													</Button>
												</div>
												<FormFieldError field={field} />
											</li>
										)}
									</form.Field>
								))}
							</ul>
							<Button
								type="button"
								variant="outline"
								className="self-start"
								onClick={() => typesField.pushValue("")}
							>
								<PlusIcon />
								Legg til ansettelsesform
							</Button>
							<FormFieldError field={typesField} />
						</Field>
					)}
				</form.Field>
			</FieldGroup>

			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<Button type="submit" className="self-start" disabled={isSubmitting}>
						Lagre
					</Button>
				)}
			</form.Subscribe>
		</form>
	);
}
