"use client";

import { FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import {
	OptionSelect,
	type OptionSelectProps,
	type SelectOption,
} from "@workspace/ui/components/option-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { cn } from "@workspace/ui/lib/utils";
import { type ComponentProps, useState } from "react";

const QUIET =
	"relative -mx-2 block h-8 border-transparent px-2 shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent";

export function InlineInput({
	value,
	label,
	type,
	className,
	onSave,
}: Readonly<{
	value: string;
	label: string;
	onSave: (value: string) => Promise<void>;
}> &
	Pick<ComponentProps<typeof Input>, "type" | "className">) {
	const [draft, setDraft] = useState(value);
	const { error, run, clearError } = useAsyncAction();

	return (
		<div className="min-w-0">
			<Input
				type={type}
				value={draft}
				aria-label={label}
				aria-invalid={error !== ""}
				className={cn(QUIET, className)}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={() => {
					if (draft !== value) void run(() => onSave(draft));
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") event.currentTarget.blur();
					if (event.key !== "Escape") return;
					setDraft(value);
					clearError();
				}}
			/>
			<FieldError>{error}</FieldError>
		</div>
	);
}

export function InlineSelect<Option extends SelectOption>({
	label,
	className,
	onSave,
	...select
}: Readonly<{ label: string; onSave: (value: Option) => Promise<void> }> &
	Omit<OptionSelectProps<Option>, "onChange" | "size" | "disabled" | "aria-label">) {
	const { isPending, error, run } = useAsyncAction();
	return (
		<div className="min-w-0">
			<OptionSelect
				{...select}
				size="sm"
				disabled={isPending}
				aria-label={label}
				className={cn(QUIET, "flex bg-transparent dark:hover:bg-transparent", className)}
				onChange={(next) => void run(() => onSave(next))}
			/>
			<FieldError>{error}</FieldError>
		</div>
	);
}
