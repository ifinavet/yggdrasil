import { Field, FieldDescription, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import type { ComponentProps, ReactNode } from "react";

type FieldState = {
	name: string;
	state: {
		meta: {
			isTouched: boolean;
			isValid: boolean;
			errors: Array<{ message?: string } | undefined>;
		};
	};
};

type TextFieldState = FieldState & {
	state: { value: string };
	handleBlur: () => void;
	handleChange: (value: string) => void;
};

type SignUpFieldProps = {
	label: string;
	description?: string;
};

type TextFieldProps = SignUpFieldProps &
	Pick<ComponentProps<typeof Input>, "type" | "placeholder" | "autoComplete"> & {
		field: TextFieldState;
	};

export function isFieldInvalid({ state: { meta } }: FieldState) {
	return meta.isTouched && !meta.isValid;
}

export function SignUpField({
	field,
	label,
	description,
	children,
}: Readonly<SignUpFieldProps & { field: FieldState; children: ReactNode }>) {
	const isInvalid = isFieldInvalid(field);
	return (
		<Field data-invalid={isInvalid}>
			<FieldLabel htmlFor={field.name}>{label}</FieldLabel>
			{children}
			{description && <FieldDescription>{description}</FieldDescription>}
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}

export function TextField({ field, label, description, ...inputProps }: Readonly<TextFieldProps>) {
	return (
		<SignUpField field={field} label={label} description={description}>
			<Input
				id={field.name}
				name={field.name}
				value={field.state.value}
				onBlur={field.handleBlur}
				onChange={(e) => field.handleChange(e.target.value)}
				aria-invalid={isFieldInvalid(field)}
				{...inputProps}
			/>
		</SignUpField>
	);
}
