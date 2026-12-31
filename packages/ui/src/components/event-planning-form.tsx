"use client";
import { useForm } from "@tanstack/react-form";
import {
	AGE_BY_ALCOHOL,
	ANSWER_CHOICES,
	PLANNING_FIELDS,
	PLANNING_QUESTIONS,
	type PlanningAnswers,
	buildPlanningFormSchema,
	VENUE_CHOICES,
} from "@workspace/shared/events/planning";
import { FOOD_PURCHASER_LABELS } from "@workspace/shared/semester/labels";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { useId, useState, type ReactNode } from "react";
import { AddressInput } from "./address-input";
import type { AddressSearch } from "../hooks/use-address-suggestions";
import { Button } from "./button";
import { FieldDescription, FieldError } from "./field";
import {
	type FormField,
	LabeledField,
	NumberField,
	SelectField,
	TextareaField,
	TextField,
} from "./form-fields";
import { RichTextEditor } from "./rich-text-editor";

const PLAIN_LABEL = "[&>[data-slot=field-label]]:font-normal";

type ChoiceKey =
	| "venue"
	| "foodAndDrinks"
	| "foodPurchasedBy"
	| "alcohol"
	| "stand";
export function EventPlanningForm<ProductId extends string>({
	initial,
	searchAddresses,
	capacityLimit,
	productId,
	products,
	onSubmit,
	submitLabel = "Send inn opplysninger",
	header,
	footer,
}: Readonly<{
	initial: PlanningAnswers;
	searchAddresses: AddressSearch;
	capacityLimit: number;
	productId?: ProductId;
	products: readonly { _id: ProductId; name: string; active: boolean }[];
	onSubmit: (
		answers: PlanningAnswers & { requestedProductId?: ProductId },
	) => Promise<unknown>;
	submitLabel?: string;
	header?: ReactNode;
	footer?: ReactNode;
}>) {
	const prefix = useId();
	const requestedProduct = products.find((product) => product._id === productId);
	const [locationInputId, setLocationInputId] = useState<string>();
	const [error, setError] = useState("");
	const defaultValues: PlanningAnswers = {
		...initial,
		ageRestriction: AGE_BY_ALCOHOL[initial.alcohol],
		requestedProductId: initial.requestedProductId ?? productId,
	};
	const form = useForm({
		defaultValues,
		validators: { onSubmit: buildPlanningFormSchema(capacityLimit) },
		onSubmit: async ({ value }) => {
			setError("");
			try {
				await onSubmit({
					...value,
					requestedProductId: value.requestedProductId as ProductId | undefined,
					ageRestriction: AGE_BY_ALCOHOL[value.alcohol],
				});
			} catch (e) {
				setError(
					getConvexErrorMessage(
						e,
						"Kunne ikke lagre. Opplysningene er bevart i skjemaet. Prøv igjen.",
					),
				);
			}
		},
	});
	function renderTextField(name: keyof typeof PLANNING_FIELDS) {
		const fieldText = PLANNING_FIELDS[name];
		return (
			<form.Field key={name} name={name}>
				{(field) => {
					const props = {
						field,
						id: `${prefix}-${name}`,
						label: fieldText.label,
						description: fieldText.hint || undefined,
						fieldClassName: PLAIN_LABEL,
						maxLength: fieldText.max,
					};
					if (name === "title") return <TextField {...props} />;
					if (name !== "description") {
						return <TextareaField {...props} rows={name === "teaser" ? 3 : 4} />;
					}
					return (
						<LabeledField {...props}>
							{(control) => (
								<RichTextEditor
									id={control.id}
									value={field.state.value}
									onChange={field.handleChange}
									onBlur={field.handleBlur}
									invalid={control["aria-invalid"]}
								/>
							)}
						</LabeledField>
					);
				}}
			</form.Field>
		);
	}
	function renderChoiceField(name: ChoiceKey, label: string, options: Record<string, string>, hint?: string) {
		return (
			<form.Field name={name}>
				{(field) => (
					<SelectField
						field={field as unknown as FormField<string>}
						id={`${prefix}-${name}`}
						label={label}
						description={hint}
						options={Object.keys(options)}
						optionLabel={(value) => options[value]}
					/>
				)}
			</form.Field>
		);
	}
	return (
		<form
			className="max-w-[65ch] space-y-12 text-left [&_[data-slot=field-label]]:-order-2 [&_[data-slot=field-label]]:text-base [&_[data-slot=field-label]]:font-semibold [&_[data-slot=field-label]]:leading-6 [&_[data-slot=field-description]]:-order-1 [&_[data-slot=field-description]]:max-w-[65ch] [&_[data-slot=field-description]]:whitespace-pre-line [&_[data-slot=field-description]]:text-base [&_[data-slot=field-description]]:leading-7 [&_[data-slot=field-description]]:text-wrap [&_[data-slot=field-description]]:text-foreground/80"
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
		>
			{header}
			<form.Field name="requestedProductId">
				{(field) => (
					<SelectField
						field={field}
						id={`${prefix}-event-type`}
						label={
							requestedProduct
								? `Dere har søkt om ${requestedProduct.name.toLowerCase()}, stemmer det eller ønsker dere noe annet?`
								: "Hvilken type arrangement ønsker dere?"
						}
						description={
							<a
								href="https://ifinavet.no/companies"
								target="_blank"
								rel="noopener noreferrer"
								className="underline underline-offset-4"
							>
								Se arrangementstyper og priser
							</a>
						}
						fieldClassName="[&>[data-slot=field-description]]:order-none"
						clearLabel="Ikke avklart"
						onClear={() => field.handleChange(undefined)}
						options={products
							.filter((product) => product.active || product._id === field.state.value)
							.map((product) => product._id as string)}
						optionLabel={(id) => products.find((product) => product._id === id)?.name}
					/>
				)}
			</form.Field>
			<section className="space-y-6">
				{renderChoiceField(
					"venue",
					PLANNING_QUESTIONS.venue.label,
					VENUE_CHOICES,
					PLANNING_QUESTIONS.venue.hint,
				)}
				<form.Field name="location">
					{(field) => (
						<LabeledField
							field={field}
							id={locationInputId}
							label="Adresse"
							fieldClassName={PLAIN_LABEL}
						>
							{(control) => (
								<AddressInput
									onInputId={setLocationInputId}
									label="Adresse"
									value={field.state.value}
									isInvalid={control["aria-invalid"]}
									onChange={field.handleChange}
									onBlur={field.handleBlur}
									searchAddresses={searchAddresses}
									pinnedSuggestions={["IFI"]}
								/>
							)}
						</LabeledField>
					)}
				</form.Field>
			</section>
			<form.Field name="capacity">
				{(field) => (
					<NumberField
						field={field}
						id={`${prefix}-capacity`}
						label={PLANNING_QUESTIONS.capacity.label}
						description={PLANNING_QUESTIONS.capacity.hint}
						min={1}
						max={capacityLimit}
						step={1}
					/>
				)}
			</form.Field>
			<form.Field name="startTime">
				{(field) => (
					<TextField
						field={field}
						id={`${prefix}-time`}
						label={PLANNING_QUESTIONS.startTime.label}
						description={PLANNING_QUESTIONS.startTime.hint}
						type="time"
					/>
				)}
			</form.Field>
			<form.Subscribe selector={(state) => state.values}>
				{(values) => (
					<>
						<section className="space-y-6">
							<div className="space-y-3">
								<h2 className="text-base font-semibold leading-6">
									{PLANNING_QUESTIONS.foodAndDrinks.label}
								</h2>
								<FieldDescription>{PLANNING_QUESTIONS.foodAndDrinks.hint}</FieldDescription>
							</div>
							{renderChoiceField("foodAndDrinks", "Skal det serveres mat og drikke?", ANSWER_CHOICES)}
							{values.foodAndDrinks !== "no" && (
								<>
									{renderChoiceField("foodPurchasedBy", "Hvem ordner serveringen?", FOOD_PURCHASER_LABELS)}
									{renderTextField("food")}
								</>
							)}
							{renderChoiceField("alcohol", PLANNING_QUESTIONS.alcohol.label, ANSWER_CHOICES, PLANNING_QUESTIONS.alcohol.hint)}
						</section>
						<section className="space-y-6" aria-labelledby={`${prefix}-content-heading`}>
							<div className="space-y-3">
								<h2 id={`${prefix}-content-heading`} className="text-base font-semibold leading-6">
									{PLANNING_QUESTIONS.description.label}
								</h2>
								<FieldDescription>{PLANNING_QUESTIONS.description.hint}</FieldDescription>
							</div>
							{renderTextField("title")}
							{renderTextField("teaser")}
							{renderTextField("description")}
						</section>
						<section className="space-y-6">
							<div className="space-y-3">
								<h2 className="text-base font-semibold leading-6">{PLANNING_QUESTIONS.stand.label}</h2>
								<FieldDescription>{PLANNING_QUESTIONS.stand.hint}</FieldDescription>
							</div>
							{renderChoiceField("stand", "Ønsker dere stand på IFI?", ANSWER_CHOICES)}
							{values.stand === "yes" && renderTextField("standDetails")}
						</section>
					</>
				)}
			</form.Subscribe>
			<form.Field name="language">
				{(field) => (
					<>
						<TextField
							field={field}
							id={`${prefix}-language`}
							label="Hvilket språk skal arrangementet holdes på?"
							list={`${prefix}-languages`}
							placeholder="Norsk, engelsk eller et annet språk"
							maxLength={100}
						/>
						<datalist id={`${prefix}-languages`}>
							<option value="Norsk" />
							<option value="Engelsk" />
						</datalist>
					</>
				)}
			</form.Field>
			{renderTextField("notes")}

			{footer}
			<div className="space-y-3">
				{error && (
					<p role="alert" className="text-destructive">
						{error}
					</p>
				)}
				<form.Subscribe selector={(state) => [state.isSubmitting, state.isValid] as const}>
					{([isSubmitting, isValid]) => (
						<>
							{!isValid && (
								<FieldError>
									Kontroller de markerte feltene før du fortsetter.
								</FieldError>
							)}
							<Button
								type="submit"
								size="lg"
								disabled={isSubmitting}
								className="h-12 w-full sm:w-auto"
							>
								{isSubmitting ? "Lagrer …" : submitLabel}
							</Button>
						</>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
