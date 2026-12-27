import { api } from "@workspace/backend/convex/api";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import { useId } from "react";
import { ChoiceSelect } from "./choice-select";
import { FieldEditor, type FieldEditorProps } from "./field-editor";
import type { TextFieldApi } from "./text-field";

const NO_GROUPS = "Legg til en arbeidsgruppe under Grupper først.";

function useGroupNames() {
	return useQuery(api.users.organization.groups.list, {})?.map(({ name }) => name);
}

export function GroupField({ field }: Readonly<{ field: TextFieldApi }>) {
	const id = useId();
	const groups = useGroupNames();
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid} className="gap-2">
			<FieldLabel htmlFor={id}>Gruppe</FieldLabel>
			<ChoiceSelect
				id={id}
				value={field.state.value}
				onChange={field.handleChange}
				choices={groups ?? []}
				emptyText={NO_GROUPS}
				disabled={!groups}
				aria-invalid={isInvalid}
				className="max-sm:data-[size=default]:h-11"
			/>
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}

export function GroupEditor(
	props: Pick<FieldEditorProps, "initialValue" | "clearLabel" | "onSave" | "onClose">,
) {
	const groups = useGroupNames();
	if (!groups) return <Skeleton className="h-10 flex-1" />;
	return <FieldEditor label="Gruppe" choices={groups} emptyText={NO_GROUPS} {...props} />;
}
