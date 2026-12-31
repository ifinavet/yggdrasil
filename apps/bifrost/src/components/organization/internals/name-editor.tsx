import { api } from "@workspace/backend/convex/api";
import { FieldEditor, type FieldEditorProps } from "@workspace/ui/components/field-editor";
import { SelectField } from "@workspace/ui/components/form-fields";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import type { ComponentProps } from "react";

const { groups, positions } = api.users.organization;

const NAME_LISTS = {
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

type NameList = keyof typeof NAME_LISTS;

function useNames(list: NameList) {
	return useQuery(NAME_LISTS[list].query, {})?.map(({ name }) => name);
}

export function NameField({
	list,
	field,
}: Readonly<{ list: NameList; field: ComponentProps<typeof SelectField<string>>["field"] }>) {
	const names = useNames(list);
	const { label, emptyText } = NAME_LISTS[list];
	return (
		<SelectField
			field={field}
			label={label}
			options={names ?? []}
			emptyText={emptyText}
			disabled={!names}
		/>
	);
}

export function NameEditor({
	list,
	...props
}: Readonly<{ list: NameList }> &
	Pick<FieldEditorProps, "initialValue" | "clearLabel" | "onSave" | "onClose">) {
	const names = useNames(list);
	const { label, emptyText } = NAME_LISTS[list];
	if (!names) return <Skeleton className="h-10 flex-1" />;
	return <FieldEditor label={label} options={names} emptyText={emptyText} {...props} />;
}
