"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { JOB_TYPES } from "@workspace/shared/constants";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import { SelectField, TextareaField, TextField } from "@workspace/ui/components/form-fields";
import { useQuery } from "convex/react";
import { Save, Send, Trash2 } from "lucide-react";
import { useRef, useTransition } from "react";
import CompanySelectField from "@/components/common/forms/company-select-field";
import DateTimePicker from "@/components/common/forms/date-time-picker";
import FormSubmitActions, {
	formSubmitOptions,
	handleFormSubmit,
} from "@/components/common/forms/form-submit-actions";
import DescriptionEditor from "@/components/common/forms/markdown-editor/editor";
import {
	type JobListingFormValues,
	jobListingFormSchema,
} from "@/constants/schemas/job-listing-form-schema";
import { JobTypeLabel } from "../job-type-label";
import ContactsSection from "./contacts-section";

export default function JobListingForm({
	onPrimarySubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
	defaultValues,
	latestDeadline,
}: Readonly<{
	onPrimarySubmitAction: (values: JobListingFormValues) => void | Promise<void>;
	onSecondarySubmitAction: (values: JobListingFormValues) => void | Promise<void>;
	onTertiarySubmitAction?: (values: JobListingFormValues) => void | Promise<void>;
	defaultValues: JobListingFormValues;
	latestDeadline: Date;
}>) {
	const settings = useQuery(api.jobListingOrders.settings.current);
	const jobTypes = [...new Set([...(settings?.jobTypes ?? JOB_TYPES), defaultValues.type])].filter(
		Boolean,
	);
	const [isDeleting, startDeleting] = useTransition();
	const publishing = useRef(true);
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: ({ formApi }) =>
				formApi.parseValuesWithSchema(
					jobListingFormSchema(publishing.current ? latestDeadline : undefined),
				),
		},
		...formSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
		}),
	});

	return (
		<form
			onSubmit={(event) =>
				void handleFormSubmit(event, () => {
					publishing.current = true;
					return form.handleSubmit({ submitAction: "primary" });
				})
			}
		>
			<FieldSet>
				<FieldGroup>
					<form.Field name="title">
						{(field) => (
							<TextField
								field={field}
								label="Tittel"
								description="Dette er hva stillingsannonsen skal hete."
								placeholder="Stillingsannonse med Navet"
								className="truncate"
							/>
						)}
					</form.Field>
				</FieldGroup>
				<FieldSeparator />
				<FieldGroup className="flex flex-col gap-4 md:flex-row">
					<form.Field name="company">{(field) => <CompanySelectField field={field} />}</form.Field>

					<form.Field name="deadline">
						{(field) => (
							<DateTimePicker
								field={field}
								label="Dato og tid for annonsen sin deadline"
								description="Velg dato og tid for når annonsen løper ut"
								latestDate={latestDeadline}
							/>
						)}
					</form.Field>

					<form.Field name="type">
						{(field) => (
							<SelectField
								field={field}
								label="Type"
								description="Velg hvilken type annonsen skal være"
								options={jobTypes}
								optionLabel={(type) => <JobTypeLabel type={type} />}
								placeholder="Velg type"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<FieldSeparator />

				<form.Field name="teaser">
					{(field) => (
						<TextareaField
							field={field}
							label="Teaser"
							description="Dette er en liten teaser av stillingsannonsen."
							className="truncate"
							placeholder="eks. Har du lyst til å jobbe med Navet?"
						/>
					)}
				</form.Field>

				<form.Field name="description">
					{(field) => (
						<DescriptionEditor
							field={field}
							title="Beskrivelse"
							description="Dette er beskrivelsen av stillingen."
						/>
					)}
				</form.Field>

				<FieldSeparator />

				<form.Subscribe selector={({ values }) => values.company?.id}>
					{(companyId) => (
						<form.Field name="contacts">
							{(field) => (
								<ContactsSection
									companyId={(companyId || undefined) as Id<"companies"> | undefined}
									field={field}
								/>
							)}
						</form.Field>
					)}
				</form.Subscribe>

				<FieldSeparator />

				<form.Field name="applicationUrl">
					{(field) => (
						<TextField
							field={field}
							label="Annonselenke"
							description="Lenken til stillingsannonsen."
							placeholder="eks. https://ifinavet.no/ny-intern"
							className="truncate"
						/>
					)}
				</form.Field>
			</FieldSet>

			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<FormSubmitActions
						className="mb-4"
						isSubmitting={isSubmitting || isDeleting}
						onSubmitAction={(submitAction) => {
							if (submitAction === "tertiary") {
								if (form.state.isSubmitting) return;
								startDeleting(async () => {
									await onTertiarySubmitAction?.(form.state.values);
								});
								return;
							}
							publishing.current = submitAction === "primary";
							void form.handleSubmit({ submitAction });
						}}
						primary={{ label: "Lagre og publiser", icon: <Send /> }}
						secondary={{ label: "Lagre og avpubliser", icon: <Save /> }}
						tertiary={onTertiarySubmitAction && { label: "Slett", icon: <Trash2 /> }}
					/>
				)}
			</form.Subscribe>
		</form>
	);
}
