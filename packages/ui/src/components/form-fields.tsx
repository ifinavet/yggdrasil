"use client";

import { DatePicker } from "@workspace/ui/components/date-picker";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldLabel,
} from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
	OptionSelect,
	type OptionSelectProps,
	type SelectOption,
} from "@workspace/ui/components/option-select";
import { Switch } from "@workspace/ui/components/switch";
import { Textarea } from "@workspace/ui/components/textarea";
import { type ComponentProps, type ElementType, type ReactNode, useId } from "react";

export type FormField<Value, Next = Value> = {
	name: string;
	state: {
		value: Value;
		meta: { isTouched: boolean; isValid: boolean; errors: readonly unknown[] };
	};
	handleBlur: () => void;
	handleChange: (value: Next) => void;
};

type FieldStatus = { state: Pick<FormField<unknown>["state"], "meta"> };

type FieldText = Readonly<{
	id?: string;
	label: ReactNode;
	description?: ReactNode;
	fieldClassName?: string;
}>;

type ControlProps<Control extends ElementType> = Omit<
	ComponentProps<Control>,
	"id" | "name" | "value" | "onChange" | "onBlur" | "children"
>;

export function isFieldInvalid({ state: { meta } }: FieldStatus) {
	return meta.isTouched && !meta.isValid;
}

export function FormFieldError({ field, id }: Readonly<{ field: FieldStatus; id?: string }>) {
	if (!isFieldInvalid(field)) return null;
	const errors = field.state.meta.errors.map((error) =>
		typeof error === "string" ? { message: error } : (error as { message?: string } | undefined),
	);
	return <FieldError id={id} errors={errors} />;
}

export function LabeledField({
	field,
	id,
	label,
	description,
	fieldClassName,
	children,
}: FieldText &
	Readonly<{
		field: FieldStatus;
		children: (control: {
			id: string;
			"aria-invalid": boolean;
			"aria-describedby": string | undefined;
		}) => ReactNode;
	}>) {
	const generatedId = useId();
	const controlId = id ?? generatedId;
	const descriptionId = `${controlId}-description`;
	const errorId = `${controlId}-error`;
	const invalid = isFieldInvalid(field);
	const describedBy = [description && descriptionId, invalid && errorId].filter(Boolean).join(" ");
	return (
		<Field data-invalid={invalid} className={fieldClassName}>
			<FieldLabel htmlFor={controlId}>{label}</FieldLabel>
			{children({
				id: controlId,
				"aria-invalid": invalid,
				"aria-describedby": describedBy || undefined,
			})}
			{description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
			<FormFieldError id={errorId} field={field} />
		</Field>
	);
}

export function TextField({
	field,
	id,
	label,
	description,
	fieldClassName,
	...input
}: FieldText &
	Readonly<{ field: FormField<string | undefined, string> }> &
	ControlProps<typeof Input>) {
	return (
		<LabeledField {...{ field, id, label, description, fieldClassName }}>
			{(control) => (
				<Input
					{...input}
					{...control}
					name={field.name}
					value={field.state.value ?? ""}
					onBlur={field.handleBlur}
					onChange={(event) => field.handleChange(event.target.value)}
				/>
			)}
		</LabeledField>
	);
}

export function TextareaField({
	field,
	id,
	label,
	description,
	fieldClassName,
	...textarea
}: FieldText &
	Readonly<{ field: FormField<string | undefined, string> }> &
	ControlProps<typeof Textarea>) {
	return (
		<LabeledField {...{ field, id, label, description, fieldClassName }}>
			{(control) => (
				<Textarea
					{...textarea}
					{...control}
					name={field.name}
					value={field.state.value ?? ""}
					onBlur={field.handleBlur}
					onChange={(event) => field.handleChange(event.target.value)}
				/>
			)}
		</LabeledField>
	);
}

export function NumberField({
	field,
	id,
	label,
	description,
	fieldClassName,
	...input
}: FieldText & Readonly<{ field: FormField<number> }> & Omit<ControlProps<typeof Input>, "type">) {
	const { value } = field.state;
	return (
		<LabeledField {...{ field, id, label, description, fieldClassName }}>
			{(control) => (
				<Input
					{...input}
					{...control}
					type="number"
					name={field.name}
					value={Number.isNaN(value) ? "" : value}
					onBlur={field.handleBlur}
					onChange={(event) => field.handleChange(event.target.valueAsNumber)}
				/>
			)}
		</LabeledField>
	);
}

export function DateField({
	field,
	id,
	label,
	description,
	fieldClassName,
	...picker
}: FieldText & Readonly<{ field: FormField<string> }> & ControlProps<typeof DatePicker>) {
	return (
		<LabeledField {...{ field, id, label, description, fieldClassName }}>
			{(control) => (
				<DatePicker
					{...picker}
					{...control}
					value={field.state.value}
					onBlur={field.handleBlur}
					onChange={field.handleChange}
				/>
			)}
		</LabeledField>
	);
}

export function SelectField<Option extends SelectOption>({
	field,
	id,
	label,
	description,
	fieldClassName,
	...select
}: FieldText &
	Readonly<{ field: FormField<Option | "" | undefined, Option> }> &
	Omit<OptionSelectProps<Option>, "id" | "name" | "value" | "onChange" | "onBlur">) {
	return (
		<LabeledField {...{ field, id, label, description, fieldClassName }}>
			{(control) => (
				<OptionSelect
					{...select}
					{...control}
					value={field.state.value}
					onBlur={field.handleBlur}
					onChange={field.handleChange}
				/>
			)}
		</LabeledField>
	);
}

export function SwitchField({
	field,
	id,
	label,
	description,
	fieldClassName,
	disabled,
}: FieldText & Readonly<{ field: FormField<boolean>; disabled?: boolean }>) {
	const generatedId = useId();
	const controlId = id ?? generatedId;
	const descriptionId = `${controlId}-description`;
	return (
		<Field orientation="horizontal" className={fieldClassName}>
			<Switch
				id={controlId}
				checked={field.state.value}
				disabled={disabled}
				aria-describedby={description ? descriptionId : undefined}
				onCheckedChange={field.handleChange}
			/>
			<FieldContent>
				<FieldLabel htmlFor={controlId}>{label}</FieldLabel>
				{description && <FieldDescription id={descriptionId}>{description}</FieldDescription>}
			</FieldContent>
		</Field>
	);
}
