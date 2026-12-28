"use client";

import { useForm } from "@tanstack/react-form";
import type { Id } from "@workspace/backend/convex/dataModel";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import {
	LabeledField,
	SelectField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { Input } from "@workspace/ui/components/input";
import { EyeOff, Save, Send } from "lucide-react";
import CompanySelectField from "@/components/common/forms/company-select-field";
import DateTimePicker from "@/components/common/forms/date-time-picker";
import FormSubmitActions, {
	formSubmitOptions,
} from "@/components/common/forms/form-submit-actions";
import DescriptionEditor from "@/components/common/forms/markdown-editor/editor";
import { FoodItemSelect } from "@/components/events/food/food-item-select";
import { type EventFormValues, eventFormSchema } from "@/constants/schemas/event-form-schema";
import Organizers from "./organizers";
import ProductSelectField from "./product-select-field";

export default function EventForm({
	onDefaultSubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
	defaultValues,
	productRequired = false,
	currentProduct,
}: Readonly<{
	onDefaultSubmitAction: (values: EventFormValues) => void | Promise<void>;
	onSecondarySubmitAction: (values: EventFormValues) => void | Promise<void>;
	onTertiarySubmitAction?: (values: EventFormValues) => void | Promise<void>;
	defaultValues: EventFormValues;
	productRequired?: boolean;
	currentProduct?: { productId: string; name: string };
}>) {
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: eventFormSchema(productRequired),
		},
		...formSubmitOptions({
			primary: onDefaultSubmitAction,
			secondary: onSecondarySubmitAction,
			tertiary: onTertiarySubmitAction,
		}),
	});

	return (
		<form className="space-y-4">
			<FieldSet className="min-w-0">
				<FieldGroup>
					<form.Field name="title">
						{(field) => (
							<TextField
								field={field}
								label="Tittel"
								placeholder="Bedriftspresentasjon med Navet"
								className="truncate"
							/>
						)}
					</form.Field>
				</FieldGroup>

				<FieldSeparator />

				<FieldGroup className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.Field name="foodItem">
						{(field) => (
							<LabeledField field={field} label="Mat">
								{({ id, "aria-invalid": invalid }) => (
									<FoodItemSelect
										allowCreate
										id={id}
										value={field.state.value as Id<"foodItems"> | undefined}
										onChange={field.handleChange}
										invalid={invalid}
										className="w-full"
									/>
								)}
							</LabeledField>
						)}
					</form.Field>

					<form.Field name="location">
						{(field) => <TextField field={field} label="Sted" placeholder="Månen" />}
					</form.Field>

					<form.Field name="participantsLimit">
						{(field) => (
							<LabeledField field={field} label="Deltaker grense">
								{(control) => (
									<Input
										{...control}
										name={field.name}
										type="number"
										value={field.state.value || ""}
										onChange={(event) =>
											field.handleChange(Number.parseInt(event.target.value, 10) || 0)
										}
										onBlur={field.handleBlur}
										placeholder="40"
										min="0"
									/>
								)}
							</LabeledField>
						)}
					</form.Field>

					<form.Field name="ageRestrictions">
						{(field) => (
							<TextField
								field={field}
								label="Aldersbegrensninger"
								placeholder="18 års aldersgrense"
							/>
						)}
					</form.Field>

					<form.Field name="language">
						{(field) => <TextField field={field} label="Språk" placeholder="Norsk" />}
					</form.Field>

					<form.Field name="hostingCompany">
						{(field) => <CompanySelectField field={field} />}
					</form.Field>
				</FieldGroup>

				<FieldSeparator />

				<FieldGroup className="grid gap-4 sm:grid-cols-2">
					<form.Field name="eventDate">
						{(field) => <DateTimePicker field={field} label="Arrangementet starter" />}
					</form.Field>

					<form.Field name="registrationDate">
						{(field) => <DateTimePicker field={field} label="Påmeldingen åpner" />}
					</form.Field>
				</FieldGroup>

				<FieldSeparator />

				<form.Field name="teaser">
					{(field) => (
						<TextareaField
							field={field}
							label="Teaser"
							className="truncate"
							placeholder="Velkommen til en magisk aften med Navet"
						/>
					)}
				</form.Field>

				<form.Field name="description">
					{(field) => <DescriptionEditor field={field} title="Beskrivelse" />}
				</form.Field>

				<FieldSeparator />

				<form.Field name="organizers">{(field) => <Organizers field={field} />}</form.Field>

				<FieldSeparator />

				<form.Field name="productId">
					{(field) => <ProductSelectField field={field} currentProduct={currentProduct} />}
				</form.Field>

				<form.Field name="externalEvent">
					{(field) => (
						<SelectField
							field={field}
							label="Arrangementtype"
							options={[false, true]}
							optionLabel={(external) => (external ? "Eksternt" : "Internt")}
							className="w-45"
						/>
					)}
				</form.Field>

				<form.Field name="externalUrl">
					{(field) => (
						<TextField
							field={field}
							label="Link til ekstern påmelding"
							placeholder="f.eks. https://ifinavet.no/"
							className="truncate"
						/>
					)}
				</form.Field>
			</FieldSet>

			<FormSubmitActions
				className="mb-4 flex-wrap"
				isSubmitting={form.state.isSubmitting}
				onSubmitAction={(submitAction) => void form.handleSubmit({ submitAction })}
				primary={{ label: "Lagre og publiser", icon: <Send /> }}
				secondary={{ label: "Lagre", icon: <Save /> }}
				tertiary={onTertiarySubmitAction && { label: "Lagre og avpubliser", icon: <EyeOff /> }}
			/>
		</form>
	);
}
