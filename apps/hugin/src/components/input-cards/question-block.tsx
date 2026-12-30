import type { AnyFieldApi } from "@tanstack/react-form";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";
import { ERROR_TEXT, ErrorLine } from "../form-controls";

export function formatErrorText(errors: readonly unknown[]): string | undefined {
	const messages = errors
		.map((error) =>
			typeof error === "string" ? error : (error as { message?: string } | undefined)?.message,
		)
		.filter(Boolean);
	return messages.length > 0 ? messages.join(", ") : undefined;
}

export function formatFieldError(field: AnyFieldApi): string | undefined {
	return formatErrorText(field.state.meta.errors ?? []);
}

export function buildQuestionIds(name: string) {
	return { promptId: `${name}-prompt`, hintId: `${name}-hint`, errorId: `${name}-error` };
}

export function getQuestionDescriptionIds(
	name: string,
	{ hint = false, invalid = false }: { hint?: boolean; invalid?: boolean },
): string | undefined {
	const { hintId, errorId } = buildQuestionIds(name);
	return cn(hint && hintId, invalid && errorId) || undefined;
}

export function QuestionBlock({
	name,
	number,
	label,
	invalid,
	error,
	hint,
	labelTargetId,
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
	labelTargetId?: string;
	optional?: string;
	className?: string;
	children: ReactNode;
}>) {
	const { promptId, hintId, errorId } = buildQuestionIds(name);
	const Prompt = labelTargetId ? "label" : "span";

	return (
		<div
			data-question={name}
			data-invalid={invalid}
			className={cn("mt-[22px] scroll-mt-[56px] pt-[22px] first:mt-0 first:pt-2", className)}
		>
			<Prompt
				id={promptId}
				htmlFor={labelTargetId}
				className={cn(
					"mb-3 block text-base font-semibold",
					invalid ? ERROR_TEXT : "text-foreground",
				)}
			>
				{number}. {label}
				{optional && (
					<span className="ml-1.5 text-caption font-normal text-muted-foreground">{optional}</span>
				)}
			</Prompt>
			{hint && (
				<p id={hintId} className="m-0 -mt-1.5 mb-3 text-caption text-muted-foreground">
					{hint}
				</p>
			)}
			{children}
			{error && <ErrorLine id={errorId}>{error}</ErrorLine>}
		</div>
	);
}
