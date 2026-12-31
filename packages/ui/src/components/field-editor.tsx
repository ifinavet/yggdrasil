"use client";

import { useForm } from "@tanstack/react-form";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { OptionSelect, type OptionSelectProps } from "@workspace/ui/components/option-select";
import { Check, X } from "lucide-react";
import { type ComponentProps, type KeyboardEvent, useEffect, useRef } from "react";
import { toast } from "sonner";

export type FieldEditorProps = Readonly<{
	label: string;
	initialValue: string;
	validate?: (value: string) => { message: string } | undefined;
	onSave: (value: string) => Promise<unknown>;
	onClose: () => void;
	input?: Pick<ComponentProps<typeof Input>, "type" | "inputMode" | "autoComplete" | "placeholder">;
}> &
	Partial<
		Pick<
			OptionSelectProps<string>,
			"options" | "optionLabel" | "clearLabel" | "emptyText" | "optionClassName"
		>
	>;

export function FieldEditor({
	label,
	initialValue,
	validate,
	onSave,
	onClose,
	options,
	optionLabel,
	clearLabel,
	emptyText,
	optionClassName,
	input,
}: FieldEditorProps) {
	const formRef = useRef<HTMLFormElement>(null);

	useEffect(() => {
		formRef.current?.querySelector<HTMLElement>("input, [role=combobox]")?.focus();
	}, []);

	const closeOnEscape = (event: KeyboardEvent) => {
		if (event.key === "Escape") onClose();
	};

	const form = useForm({
		defaultValues: { value: initialValue },
		onSubmit: async ({ value: { value } }) => {
			if (value === initialValue) return onClose();
			try {
				await onSave(value);
				onClose();
			} catch (error) {
				toast.error(`Kunne ikke lagre ${label.toLowerCase()}`, {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});

	return (
		<form
			ref={formRef}
			noValidate
			className="flex min-w-0 flex-1 items-start gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<form.Field name="value" validators={{ onSubmit: ({ value }) => validate?.(value) }}>
				{(field) => {
					const isInvalid = !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid} className="min-w-0 flex-1 gap-1">
							{options ? (
								<OptionSelect
									value={field.state.value}
									onChange={field.handleChange}
									onClear={() => field.handleChange("")}
									options={options}
									optionLabel={optionLabel}
									clearLabel={clearLabel}
									emptyText={emptyText}
									optionClassName={optionClassName}
									aria-label={label}
									className="data-[size=default]:h-10"
									onKeyDown={closeOnEscape}
								/>
							) : (
								<Input
									{...input}
									className="h-10"
									aria-label={label}
									aria-invalid={isInvalid}
									spellCheck={false}
									value={field.state.value}
									onBlur={field.handleBlur}
									onKeyDown={closeOnEscape}
									onChange={(event) => field.handleChange(event.target.value)}
								/>
							)}
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<Button
						type="submit"
						size="icon-lg"
						disabled={isSubmitting}
						onKeyDown={closeOnEscape}
						aria-label={`Lagre ${label.toLowerCase()}`}
					>
						<Check aria-hidden />
					</Button>
				)}
			</form.Subscribe>
			<Button
				type="button"
				size="icon-lg"
				variant="ghost"
				aria-label="Avbryt"
				onClick={onClose}
				onKeyDown={closeOnEscape}
			>
				<X aria-hidden />
			</Button>
		</form>
	);
}
