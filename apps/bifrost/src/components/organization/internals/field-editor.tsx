"use client";

import { useForm } from "@tanstack/react-form";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Check, X } from "lucide-react";
import { type ComponentProps, useEffect, useId, useRef } from "react";
import { toast } from "sonner";

export type FieldEditorProps = Readonly<{
	label: string;
	initialValue: string;
	validate?: (value: string) => { message: string } | undefined;
	onSave: (value: string) => Promise<unknown>;
	onClose: () => void;
	choices?: readonly string[];
	suggestions?: readonly string[];
	input?: Pick<ComponentProps<typeof Input>, "type" | "inputMode" | "autoComplete" | "placeholder">;
}>;

export function FieldEditor({
	label,
	initialValue,
	validate,
	onSave,
	onClose,
	choices,
	suggestions,
	input,
}: FieldEditorProps) {
	const suggestionsId = useId();
	const formRef = useRef<HTMLFormElement>(null);

	useEffect(() => {
		formRef.current?.querySelector<HTMLElement>("input, [role=combobox]")?.focus();
	}, []);

	const form = useForm({
		defaultValues: { value: initialValue },
		onSubmit: async ({ value: { value } }) => {
			if (value === initialValue) return onClose();
			try {
				await onSave(value);
				onClose();
			} catch (error) {
				toast.error(`Kunne ikke lagre ${label.toLowerCase()}`, {
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});

	return (
		<form
			ref={formRef}
			noValidate
			data-field-editor
			className="flex min-w-0 flex-1 items-start gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				form.handleSubmit();
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape") onClose();
			}}
		>
			<form.Field name="value" validators={{ onSubmit: ({ value }) => validate?.(value) }}>
				{(field) => {
					const isInvalid = !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid} className="min-w-0 flex-1 gap-1">
							{choices ? (
								<Select value={field.state.value} onValueChange={field.handleChange}>
									<SelectTrigger aria-label={label} className="h-10 w-full capitalize">
										<SelectValue placeholder="Velg" />
									</SelectTrigger>
									<SelectContent>
										{choices.map((choice) => (
											<SelectItem key={choice} value={choice} className="capitalize">
												{choice}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							) : (
								<Input
									{...input}
									className="h-10"
									aria-label={label}
									aria-invalid={isInvalid}
									spellCheck={false}
									list={suggestions && suggestionsId}
									value={field.state.value}
									onBlur={field.handleBlur}
									onChange={(event) => field.handleChange(event.target.value)}
								/>
							)}
							{suggestions && (
								<datalist id={suggestionsId}>
									{suggestions.map((suggestion) => (
										<option key={suggestion} value={suggestion} />
									))}
								</datalist>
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
						aria-label={`Lagre ${label.toLowerCase()}`}
					>
						<Check aria-hidden />
					</Button>
				)}
			</form.Subscribe>
			<Button type="button" size="icon-lg" variant="ghost" aria-label="Avbryt" onClick={onClose}>
				<X aria-hidden />
			</Button>
		</form>
	);
}
