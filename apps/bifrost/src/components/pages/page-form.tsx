"use client";

import { useForm } from "@tanstack/react-form";
import { FieldSet } from "@workspace/ui/components/field";
import { TextField } from "@workspace/ui/components/form-fields";
import { Separator } from "@workspace/ui/components/separator";
import {
	buildFormSubmitOptions,
	handleFormSubmit,
	PublishActions,
	type SubmitCallbacks,
} from "@/components/common/forms/form-submit-actions";
import { ContentField } from "@/components/common/forms/markdown-editor/content-field";
import { type PageFormValues, pageSchema } from "@/constants/schemas/page-form-schema";

export default function PageForm({
	defaultValues,
	onPrimarySubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
}: Readonly<{ defaultValues: PageFormValues }> & SubmitCallbacks<PageFormValues>) {
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: pageSchema,
		},
		...buildFormSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
			tertiary: onTertiarySubmitAction,
		}),
	});

	return (
		<form
			onSubmit={(event) => void handleFormSubmit(event, form.handleSubmit)}
			className="space-y-2"
		>
			<FieldSet>
				<form.Field name="title">
					{(field) => (
						<TextField
							field={field}
							label="Tittel"
							description="En kort informativ tittel som beskriver siden."
							placeholder="Tittel"
							className="truncate"
						/>
					)}
				</form.Field>

				<Separator className="my-4" />

				<form.Field name="content">
					{(field) => (
						<ContentField
							field={field}
							description="Innholdet på siden."
							placeholder="Lag en bra side, foreksempel en personvernerklæring"
							className="min-h-[60vh]"
						/>
					)}
				</form.Field>
			</FieldSet>

			<PublishActions
				isSubmitting={form.state.isSubmitting}
				onSubmitAction={(submitAction) => void form.handleSubmit({ submitAction })}
				canUnpublish={Boolean(onTertiarySubmitAction)}
			/>
		</form>
	);
}
