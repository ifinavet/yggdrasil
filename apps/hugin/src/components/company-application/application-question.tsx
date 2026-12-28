import { Input } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import type { ComponentProps, ReactNode } from "react";
import { getQuestionDescriptionIds, QuestionBlock } from "@/components/input-cards/question-block";
import { isOptionalQuestion, type QuestionKey, questionNumber } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";

export function FormSection({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<h2 className="m-0 mt-[26px] text-[17px] leading-tight font-bold tracking-[-0.01em] text-primary">
			{children}
		</h2>
	);
}

export function ApplicationQuestion({
	name,
	label,
	error,
	hint,
	labelFor,
	children,
}: Readonly<{
	name: QuestionKey;
	label: string;
	error?: string;
	hint?: ReactNode;
	labelFor?: string;
	children: ReactNode;
}>) {
	return (
		<QuestionBlock
			name={name}
			number={questionNumber(name)}
			label={label}
			invalid={Boolean(error)}
			error={error}
			hint={hint}
			labelFor={labelFor}
			optional={isOptionalQuestion(name) ? COPY.optional : undefined}
			className="pt-0"
		>
			{children}
		</QuestionBlock>
	);
}

export function answerAria(name: QuestionKey, error: string | undefined, { hint = false } = {}) {
	return {
		"aria-invalid": error ? true : undefined,
		"aria-describedby": getQuestionDescriptionIds(name, { hint, invalid: Boolean(error) }),
	};
}

export function TextAnswer({
	invalid,
	onValueChange,
	className,
	...props
}: Readonly<
	Omit<ComponentProps<"input">, "onChange"> & {
		invalid: boolean;
		onValueChange: (value: string) => void;
	}
>) {
	return (
		<Input
			inputSize="lg"
			aria-invalid={invalid || undefined}
			{...props}
			onChange={(event) => onValueChange(event.target.value)}
			className={className}
		/>
	);
}

export function LongTextAnswer({
	invalid,
	onValueChange,
	className,
	...props
}: Readonly<
	Omit<ComponentProps<"textarea">, "onChange"> & {
		invalid: boolean;
		onValueChange: (value: string) => void;
	}
>) {
	return (
		<Textarea
			inputSize="lg"
			aria-invalid={invalid || undefined}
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
			<label htmlFor={htmlFor} className="text-[12.5px] font-semibold text-muted-foreground">
				{label}
			</label>
			{children}
		</div>
	);
}
