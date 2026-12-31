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
	{ hasHint = false, isInvalid = false }: { hasHint?: boolean; isInvalid?: boolean },
): string | undefined {
	const { hintId, errorId } = buildQuestionIds(name);
	return cn(hasHint && hintId, isInvalid && errorId) || undefined;
}

export function QuestionBlock({
	name,
	number,
	label,
	isInvalid,
	error,
	hint,
	labelTargetId,
	optionalLabel,
	className,
	children,
}: Readonly<{
	name: string;
	number: number;
	label: string;
	isInvalid: boolean;
	error?: string;
	hint?: ReactNode;
	labelTargetId?: string;
	optionalLabel?: string;
	className?: string;
	children: ReactNode;
}>) {
	const { promptId, hintId, errorId } = buildQuestionIds(name);
	const Prompt = labelTargetId ? "label" : "span";

	return (
		<div
			data-question={name}
			data-invalid={isInvalid}
			className={cn("mt-[22px] scroll-mt-[56px] pt-[22px] first:mt-0 first:pt-2", className)}
		>
			<Prompt
				id={promptId}
				htmlFor={labelTargetId}
				className={cn(
					"mb-3 block text-base font-semibold",
					isInvalid ? ERROR_TEXT : "text-foreground",
				)}
			>
				{number}. {label}
				{optionalLabel && (
					<span className="ml-1.5 text-caption font-normal text-muted-foreground">
						{optionalLabel}
					</span>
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
