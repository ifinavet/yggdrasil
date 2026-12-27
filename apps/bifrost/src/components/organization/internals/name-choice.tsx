import { api } from "@workspace/backend/convex/api";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import { useId } from "react";
import { ChoiceSelect } from "./choice-select";
import { FieldEditor, type FieldEditorProps } from "./field-editor";
import type { TextFieldApi } from "./text-field";

const { groups, positions } = api.users.organization;

const LISTS = {
	group: {
		label: "Gruppe",
		query: groups.list,
		emptyText: "Legg til en arbeidsgruppe under Grupper først.",
	},
	position: {
		label: "Verv",
		query: positions.list,
		emptyText: "Legg til et verv under Verv først.",
	},
} as const;

type List = keyof typeof LISTS;

function useNames(list: List) {
	return useQuery(LISTS[list].query, {})?.map(({ name }) => name);
}

export function NameField({ list, field }: Readonly<{ list: List; field: TextFieldApi }>) {
	const id = useId();
	const names = useNames(list);
	const { label, emptyText } = LISTS[list];
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid} className="gap-2">
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<ChoiceSelect
				id={id}
				value={field.state.value}
				onChange={field.handleChange}
				choices={names ?? []}
				emptyText={emptyText}
				disabled={!names}
				aria-invalid={isInvalid}
				className="max-sm:data-[size=default]:h-11"
			/>
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}

export function NameEditor({
	list,
	...props
}: Readonly<{ list: List }> &
	Pick<FieldEditorProps, "initialValue" | "clearLabel" | "onSave" | "onClose">) {
	const names = useNames(list);
	const { label, emptyText } = LISTS[list];
	if (!names) return <Skeleton className="h-10 flex-1" />;
	return <FieldEditor label={label} choices={names} emptyText={emptyText} {...props} />;
}
