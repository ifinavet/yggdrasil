import { api } from "@workspace/backend/convex/api";
import { FieldEditor, type FieldEditorProps } from "@workspace/ui/components/field-editor";
import { SelectField } from "@workspace/ui/components/form-fields";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import type { ComponentProps } from "react";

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

export function NameField({
	list,
	field,
}: Readonly<{ list: List; field: ComponentProps<typeof SelectField<string>>["field"] }>) {
	const names = useNames(list);
	const { label, emptyText } = LISTS[list];
	return (
		<SelectField
			field={field}
			label={label}
			options={names ?? []}
			emptyText={emptyText}
			disabled={!names}
			optionClassName="max-sm:min-h-11"
		/>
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
	return (
		<FieldEditor
			label={label}
			options={names}
			emptyText={emptyText}
			optionClassName="max-sm:min-h-11"
			{...props}
		/>
	);
}
