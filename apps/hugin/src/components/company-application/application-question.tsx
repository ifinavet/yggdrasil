import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import { Heading } from "@workspace/ui/components/title";
import type { ComponentProps, ReactNode } from "react";
import { getQuestionDescriptionIds, QuestionBlock } from "@/components/input-cards/question-block";
import { getQuestionNumber, isOptionalQuestion, type QuestionKey } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";

export function FormSection({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<Heading size="lg" className="mt-[26px] text-primary">
			{children}
		</Heading>
	);
}

export function ApplicationQuestion({
	name,
	label,
	error,
	hint,
	labelTargetId,
	children,
}: Readonly<{
	name: QuestionKey;
	label: string;
	error?: string;
	hint?: ReactNode;
	labelTargetId?: string;
	children: ReactNode;
}>) {
	return (
		<QuestionBlock
			name={name}
			number={getQuestionNumber(name)}
			label={label}
			isInvalid={Boolean(error)}
			error={error}
			hint={hint}
			labelTargetId={labelTargetId}
			optionalLabel={isOptionalQuestion(name) ? COPY.optional : undefined}
			className="pt-0"
		>
			{children}
		</QuestionBlock>
	);
}

export function buildAnswerAria(
	name: QuestionKey,
	error: string | undefined,
	{ hasHint = false } = {},
) {
	return {
		"aria-invalid": error ? true : undefined,
		"aria-describedby": getQuestionDescriptionIds(name, { hasHint, isInvalid: Boolean(error) }),
	};
}

export function TextAnswer({
	isInvalid,
	onValueChange,
	className,
	...props
}: Readonly<
	Omit<ComponentProps<"input">, "onChange"> & {
		isInvalid: boolean;
		onValueChange: (value: string) => void;
	}
>) {
	return (
		<Input
			inputSize="lg"
			aria-invalid={isInvalid || undefined}
			{...props}
			onChange={(event) => onValueChange(event.target.value)}
			className={className}
		/>
	);
}

export function LongTextAnswer({
	isInvalid,
	onValueChange,
	className,
	...props
}: Readonly<
	Omit<ComponentProps<"textarea">, "onChange"> & {
		isInvalid: boolean;
		onValueChange: (value: string) => void;
	}
>) {
	return (
		<Textarea
			inputSize="lg"
			aria-invalid={isInvalid || undefined}
			{...props}
			onChange={(event) => onValueChange(event.target.value)}
			className={className}
		/>
	);
}

export function FieldLabel({
	htmlFor,
	label,
	children,
}: Readonly<{ htmlFor: string; label: string; children: ReactNode }>) {
	return (
		<div className="grid gap-1">
			<label htmlFor={htmlFor} className="text-caption font-semibold text-muted-foreground">
				{label}
			</label>
			{children}
		</div>
	);
}
