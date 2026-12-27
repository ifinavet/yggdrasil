import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { type ComponentProps, useId } from "react";

export type TextFieldApi = {
	name: string;
	state: {
		value: string;
		meta: { isTouched: boolean; isValid: boolean; errors: Array<{ message?: string } | undefined> };
	};
	handleChange: (value: string) => void;
	handleBlur: () => void;
};

export function TextField({
	field,
	label,
	onValueChange,
	autoComplete = "off",
	...input
}: Readonly<{
	field: TextFieldApi;
	label: string;
	onValueChange?: (value: string) => void;
}> &
	Pick<ComponentProps<typeof Input>, "type" | "placeholder" | "maxLength" | "autoComplete">) {
	const id = useId();
	const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
	return (
		<Field data-invalid={isInvalid} className="gap-2">
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<Input
				{...input}
				id={id}
				name={field.name}
				className="max-sm:h-11"
				value={field.state.value}
				autoComplete={autoComplete}
				spellCheck={false}
				aria-invalid={isInvalid}
				onBlur={field.handleBlur}
				onChange={(event) => {
					field.handleChange(event.target.value);
					onValueChange?.(event.target.value);
				}}
			/>
			{isInvalid && <FieldError errors={field.state.meta.errors} />}
		</Field>
	);
}
