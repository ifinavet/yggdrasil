"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	buildOrderListingSchema,
	type JobListingOrderSettings,
	LISTING_FIELD_LABELS,
	type OrderListing,
} from "@workspace/shared/job-listing-orders";
import { getOsloDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldGroup } from "@workspace/ui/components/field";
import { LabeledField, SelectField, TextField } from "@workspace/ui/components/form-fields";
import { RichTextEditor } from "@workspace/ui/components/rich-text-editor";
import { useMutation } from "convex/react";
import { toast } from "sonner";

export function OrderItemEditor({
	itemId,
	listing,
	settings,
	onDone,
}: Readonly<{
	itemId: Id<"jobListingOrderItems">;
	listing: OrderListing;
	settings: JobListingOrderSettings;
	onDone: () => void;
}>) {
	const updateItem = useMutation(api.jobListingOrders.admin.updateItem);
	const form = useForm({
		defaultValues: listing,
		validators: { onSubmit: buildOrderListingSchema(settings, getOsloDay(Date.now())) },
		onSubmit: async ({ value }) => {
			try {
				await updateItem({ itemId, ...value });
				toast.success("Annonsen er oppdatert");
				onDone();
			} catch (error) {
				toast.error(getConvexErrorMessage(error, "Kunne ikke lagre annonsen."));
			}
		},
	});

	return (
		<form
			className="flex flex-col gap-6"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<FieldGroup>
				<form.Field name="title">
					{(field) => <TextField field={field} label={LISTING_FIELD_LABELS.title} />}
				</form.Field>
				<form.Field name="teaser">
					{(field) => <TextField field={field} label={LISTING_FIELD_LABELS.teaser} />}
				</form.Field>
				<form.Field name="description">
					{(field) => (
						<LabeledField field={field} label={LISTING_FIELD_LABELS.description}>
							{({ id, "aria-invalid": invalid }) => (
								<RichTextEditor
									id={id}
									value={field.state.value}
									onChange={field.handleChange}
									onBlur={field.handleBlur}
									invalid={invalid}
								/>
							)}
						</LabeledField>
					)}
				</form.Field>
				<form.Field name="applicationUrl">
					{(field) => (
						<TextField field={field} label={LISTING_FIELD_LABELS.applicationUrl} type="url" />
					)}
				</form.Field>
				<div className="grid gap-6 sm:grid-cols-2">
					<form.Field name="deadline">
						{(field) => (
							<TextField field={field} label={LISTING_FIELD_LABELS.deadline} type="date" />
						)}
					</form.Field>
					<form.Field name="type">
						{(field) => (
							<SelectField
								field={field}
								label={LISTING_FIELD_LABELS.type}
								options={settings.jobTypes}
							/>
						)}
					</form.Field>
				</div>
			</FieldGroup>
			<div className="flex justify-end gap-2">
				<Button type="button" variant="outline" onClick={onDone}>
					Avbryt
				</Button>
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" disabled={isSubmitting}>
							Lagre
						</Button>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
