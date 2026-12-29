"use client";

import { useForm } from "@tanstack/react-form";
import { Button } from "@workspace/ui/components/button";
import { FieldSet } from "@workspace/ui/components/field";
import { LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { Send, Trash } from "lucide-react";
import {
	buildFormSubmitOptions,
	handleFormSubmit,
} from "@/components/common/forms/form-submit-actions";
import DescriptionEditor from "@/components/common/forms/markdown-editor/editor";
import { type CompanyFormValues, companySchema } from "@/constants/schemas/companies-form-schema";
import SelectImage from "./select-image";

export default function CompanyForm({
	defaultValues,
	onPrimarySubmitAction,
	onSecondarySubmitAction,
}: Readonly<{
	defaultValues: CompanyFormValues;
	onPrimarySubmitAction: (values: CompanyFormValues) => void | Promise<void>;
	onSecondarySubmitAction?: (values: CompanyFormValues) => void | Promise<void>;
}>) {
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: companySchema,
		},
		...buildFormSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
		}),
	});

	return (
		<form
			onSubmit={(event) => void handleFormSubmit(event, form.handleSubmit)}
			className="space-y-8"
		>
			<FieldSet>
				<form.Field name="name">
					{(field) => (
						<TextField
							field={field}
							label="Bedrifts navn"
							description="Skriv inn bedriftens navn her."
						/>
					)}
				</form.Field>

				<form.Field name="orgNumber">
					{(field) => (
						<TextField
							field={field}
							label="Org. nr."
							description="Skriv inn bedriftens organisasjonsnummer her."
						/>
					)}
				</form.Field>

				<form.Field name="image">
					{(field) => (
						<LabeledField
							field={field}
							label="Bedrifts bilde"
							description="Velg et bilde for bedriften her."
						>
							{() => <SelectImage field={field} />}
						</LabeledField>
					)}
				</form.Field>

				<form.Field name="description">
					{(field) => (
						<DescriptionEditor
							field={field}
							title="beskrivelse"
							description="Dette er beskrivelsen av bedriften."
						/>
					)}
				</form.Field>
			</FieldSet>

			<div className="mb-4 flex flex-wrap gap-4">
				<Button
					type="button"
					disabled={form.state.isSubmitting}
					onClick={() => void form.handleSubmit({ submitAction: "primary" })}
				>
					<Send /> {form.state.isSubmitting ? "Jobber..." : "Lagre og publiser"}
				</Button>
				{onSecondarySubmitAction && (
					<Button
						type="button"
						disabled={form.state.isSubmitting}
						variant="destructive"
						onClick={() => void form.handleSubmit({ submitAction: "secondary" })}
					>
						<Trash /> {form.state.isSubmitting ? "Jobber..." : "Slett Bedrift"}
					</Button>
				)}
			</div>
		</form>
	);
}
