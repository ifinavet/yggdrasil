"use client";

import { useForm } from "@tanstack/react-form";
import { EditorContent } from "@tiptap/react";
import { FieldGroup, FieldSeparator, FieldSet } from "@workspace/ui/components/field";
import {
	LabeledField,
	SelectField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { EyeOff, Save, Send } from "lucide-react";
import { useCallback } from "react";
import FormSubmitActions, {
	formSubmitOptions,
	handleFormSubmit,
} from "@/components/common/forms/form-submit-actions";
import { EditorMenu } from "@/components/common/forms/markdown-editor/markdown-editor";
import { useContentEditor } from "@/components/common/forms/markdown-editor/use-content-editor";
import { cardIcons } from "@/constants/resource-constants";
import { type ResourceFormValues, resourceSchema } from "@/constants/schemas/resource-form-schema";

export default function ResourceForm({
	defaultValues,
	onPrimarySubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
}: Readonly<{
	defaultValues: ResourceFormValues;
	onPrimarySubmitAction: (values: ResourceFormValues) => void | Promise<void>;
	onSecondarySubmitAction: (values: ResourceFormValues) => void | Promise<void>;
	onTertiarySubmitAction?: (values: ResourceFormValues) => void | Promise<void>;
}>) {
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

	const setContent = useCallback((html: string) => form.setFieldValue("content", html), [form]);

	const editor = useContentEditor({
		placeholder: "Skriv en helt fantaskisk ressurs som alle i Navet kan ha glede av å lese!",
		initialContent: form.state.values.content,
		onContentChange: setContent,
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
								label="Tag"
								description="En tag for å grupere ressurser med samme tema eller fokus"
								placeholder="f.eks how-to-bedpress"
								className="truncate"
							/>
						)}
					</form.Field>

					<form.Field name="icon">
						{(field) => (
							<SelectField
								field={field}
								label="Icon"
								description="Velg et icon."
								options={Object.keys(cardIcons)}
								optionLabel={(name) => {
									const Icon = cardIcons[name as keyof typeof cardIcons];
									return (
										<>
											<Icon className="h-4 w-4" />
											<span className="capitalize">{name}</span>
										</>
									);
								}}
								placeholder="Velg ikon"
								className="w-40"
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
					<FieldSeparator />
					<form.Field name="content">
						{(field) => (
							<LabeledField field={field} label="Innhold" description="Innholdet til ressursen">
								{() => (
									<div className="min-h-[50vh] overflow-clip rounded-md border">
										<EditorMenu editor={editor} />
										<EditorContent editor={editor} />
									</div>
								)}
							</LabeledField>
						)}
					</form.Field>
				</FieldGroup>

				<FormSubmitActions
					className="flex-row gap-2"
					isSubmitting={form.state.isSubmitting}
					onSubmitAction={(submitAction) => void form.handleSubmit({ submitAction })}
					primary={{ label: "Lagre og publiser", icon: <Send /> }}
					secondary={{ label: "Lagre", icon: <Save /> }}
					tertiary={onTertiarySubmitAction && { label: "Lagre og avpubliser", icon: <EyeOff /> }}
				/>
			</FieldSet>
		</form>
	);
}
