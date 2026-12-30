"use client";

import type { JobListingOrderSettings } from "@workspace/shared/job-listing-orders";
import { CharacterCount } from "@workspace/ui/components/character-count";
import {
	LabeledField,
	SelectField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { RichTextEditor } from "@workspace/ui/components/rich-text-editor";
import type { ReactNode } from "react";
import { listingCopy } from "@/lib/job-listing-order/copy";
import type { OrderFormApi } from "./use-order-form";

export function ListingFieldset({
	form,
	index,
	settings,
	today,
	action,
}: Readonly<{
	form: OrderFormApi;
	index: number;
	settings: JobListingOrderSettings;
	today: string;
	action?: ReactNode;
}>) {
	const id = (name: string) => `order-listing-${index}-${name}`;

	return (
		<fieldset aria-labelledby={id("heading")} className="flex min-w-0 flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h3 id={id("heading")} className="font-semibold">
					{listingCopy.legend(index + 1)}
				</h3>
				{action}
			</div>
			<form.Field name={`listings[${index}].title`}>
				{(field) => (
					<TextField
						field={field}
						label={listingCopy.title}
						description={
							<CharacterCount length={field.state.value.length} max={settings.titleMaxLength} />
						}
						maxLength={settings.titleMaxLength}
					/>
				)}
			</form.Field>
			<form.Field name={`listings[${index}].teaser`}>
				{(field) => (
					<TextareaField
						field={field}
						label={listingCopy.teaser}
						description={
							<CharacterCount length={field.state.value.length} max={settings.teaserMaxLength} />
						}
						maxLength={settings.teaserMaxLength}
						rows={2}
					/>
				)}
			</form.Field>
			<form.Field name={`listings[${index}].description`}>
				{(field) => (
					<LabeledField field={field} label={listingCopy.description}>
						{({ id, "aria-invalid": invalid }) => (
							<RichTextEditor
								id={id}
								value={field.state.value}
								invalid={invalid}
								onBlur={field.handleBlur}
								onChange={field.handleChange}
							/>
						)}
					</LabeledField>
				)}
			</form.Field>
			<form.Field name={`listings[${index}].applicationUrl`}>
				{(field) => (
					<TextField
						field={field}
						label={listingCopy.applicationUrl}
						type="url"
						inputMode="url"
						placeholder={listingCopy.applicationUrlPlaceholder}
					/>
				)}
			</form.Field>
			<div className="grid gap-5 sm:grid-cols-2">
				<form.Field name={`listings[${index}].deadline`}>
					{(field) => (
						<TextField field={field} label={listingCopy.deadline} type="date" min={today} />
					)}
				</form.Field>
				<form.Field name={`listings[${index}].type`}>
					{(field) => (
						<SelectField
							field={field}
							label={listingCopy.type}
							options={settings.jobTypes}
							placeholder={listingCopy.typePlaceholder}
						/>
					)}
				</form.Field>
			</div>
		</fieldset>
	);
}
