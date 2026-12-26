import type { AnyFieldApi } from "@tanstack/react-form";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { ERROR_TEXT, ErrorLine } from "../form-controls";

export function errorText(errors: readonly unknown[]): string | undefined {
	const messages = errors
		.map((error) =>
			typeof error === "string" ? error : (error as { message?: string } | undefined)?.message,
		)
		.filter(Boolean);
	return messages.length > 0 ? messages.join(", ") : undefined;
}

export function fieldErrorText(field: AnyFieldApi): string | undefined {
	return errorText(field.state.meta.errors ?? []);
}

export function questionIds(name: string) {
	return { promptId: `${name}-prompt`, hintId: `${name}-hint`, errorId: `${name}-error` };
}

export function questionDescribedBy(
	name: string,
	{ hint = false, invalid = false }: { hint?: boolean; invalid?: boolean },
): string | undefined {
	const { hintId, errorId } = questionIds(name);
	return cn(hint && hintId, invalid && errorId) || undefined;
}

export function isFieldInvalid(field: AnyFieldApi): boolean {
	return field.state.meta.isTouched && !field.state.meta.isValid;
}

export function QuestionBlock({
	name,
	number,
	label,
	invalid,
	error,
	hint,
	labelFor,
	optional,
	className,
	children,
}: Readonly<{
	name: string;
	number: number;
	label: string;
	invalid: boolean;
	error?: string;
	hint?: ReactNode;
	labelFor?: string;
	optional?: string;
	className?: string;
	children: ReactNode;
}>) {
	const { promptId, hintId, errorId } = questionIds(name);
	const Prompt = labelFor ? "label" : "span";

	return (
		<div
			data-question={name}
			data-invalid={invalid}
			className={cn("mt-[22px] scroll-mt-[56px] pt-[22px] first:mt-0 first:pt-2", className)}
		>
			<Prompt
				id={promptId}
				htmlFor={labelFor}
				className={cn(
					"mb-3 block font-semibold text-[15px] leading-[1.35]",
					invalid ? ERROR_TEXT : "text-foreground",
				)}
			>
				{number}. {label}
				{optional && (
					<span className="ml-1.5 font-normal text-[13px] text-muted-foreground">{optional}</span>
				)}
			</Prompt>
			{hint && (
				<p id={hintId} className="m-0 -mt-1.5 mb-3 text-[13px] text-muted-foreground leading-[1.4]">
					{hint}
				</p>
			)}
			{children}
			{error && <ErrorLine id={errorId}>{error}</ErrorLine>}
		</div>
	);
}
