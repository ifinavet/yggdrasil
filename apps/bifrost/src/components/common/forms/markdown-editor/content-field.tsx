"use client";

import { EditorContent } from "@tiptap/react";
import { type FormField, LabeledField } from "@workspace/ui/components/form-fields";
import { cn } from "@workspace/ui/lib/utils";
import { EditorMenu } from "./markdown-editor";
import { useContentEditor } from "./use-content-editor";

export function ContentField({
	field,
	description,
	placeholder,
	className,
}: Readonly<{
	field: FormField<string>;
	description: string;
	placeholder: string;
	className?: string;
}>) {
	const editor = useContentEditor({
		placeholder,
		initialContent: field.state.value,
		onContentChange: field.handleChange,
	});

	return (
		<LabeledField field={field} label="Innhold" description={description}>
			{() => (
				<div className={cn("overflow-clip rounded-md border", className)}>
					<EditorMenu editor={editor} />
					<EditorContent editor={editor} />
				</div>
			)}
		</LabeledField>
	);
}
