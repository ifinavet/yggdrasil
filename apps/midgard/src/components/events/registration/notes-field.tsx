import { type FormField, TextField } from "@workspace/ui/components/form-fields";

export function NotesField({ field }: Readonly<{ field: FormField<string | undefined, string> }>) {
	return (
		<TextField
			field={field}
			label="Allergier eller andre merknader"
			description="Har du noen allergier, eller andre merknader?"
			placeholder="eks. Nøtter"
			autoComplete="off"
			inputSize="lg"
		/>
	);
}
