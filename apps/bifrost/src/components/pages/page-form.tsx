"use client";

import { useForm } from "@tanstack/react-form";
import { EditorContent } from "@tiptap/react";
import { FieldSet } from "@workspace/ui/components/field";
import { LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { Separator } from "@workspace/ui/components/separator";
import { EyeOff, Save, Send } from "lucide-react";
import { useCallback } from "react";
import FormSubmitActions, {
	formSubmitOptions,
	handleFormSubmit,
} from "@/components/common/forms/form-submit-actions";
import { EditorMenu } from "@/components/common/forms/markdown-editor/markdown-editor";
import { useContentEditor } from "@/components/common/forms/markdown-editor/use-content-editor";
import { type PageFormValues, pageSchema } from "@/constants/schemas/page-form-schema";

export default function PageForm({
	defaultValues,
	onPrimarySubmitAction,
	onSecondarySubmitAction,
	onTertiarySubmitAction,
}: Readonly<{
	defaultValues: PageFormValues;
	onPrimarySubmitAction: (values: PageFormValues) => void | Promise<void>;
	onSecondarySubmitAction: (values: PageFormValues) => void | Promise<void>;
	onTertiarySubmitAction?: (values: PageFormValues) => void | Promise<void>;
}>) {
	const form = useForm({
		defaultValues,
		validators: {
			onSubmit: pageSchema,
		},
		...formSubmitOptions({
			primary: onPrimarySubmitAction,
			secondary: onSecondarySubmitAction,
			tertiary: onTertiarySubmitAction,
		}),
	});

	const setContent = useCallback((html: string) => form.setFieldValue("content", html), [form]);

	const editor = useContentEditor({
		placeholder: "Lag en bra side, foreksempel en personvernerklæring",
		initialContent: form.state.values.content,
		onContentChange: setContent,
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
						<LabeledField field={field} label="Innhold" description="Innholdet på siden.">
							{() => (
								<div className="min-h-[60vh] overflow-clip rounded-md border">
									<EditorMenu editor={editor} />
									<EditorContent editor={editor} />
								</div>
							)}
						</LabeledField>
					)}
				</form.Field>
			</FieldSet>

			<FormSubmitActions
				className="flex-wrap"
				isSubmitting={form.state.isSubmitting}
				onSubmitAction={(submitAction) => void form.handleSubmit({ submitAction })}
				primary={{ label: "Lagre og publiser", icon: <Send /> }}
				secondary={{ label: "Lagre", icon: <Save /> }}
				tertiary={onTertiarySubmitAction && { label: "Lagre og avpubliser", icon: <EyeOff /> }}
			/>
		</form>
	);
}
