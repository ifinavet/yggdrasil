"use client";

import { ActionHint } from "@workspace/ui/components/action-button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

const CLEARED = " ";

export type SelectOption = string | number | boolean;

export type OptionSelectProps<Option extends SelectOption> = Readonly<{
	value: Option | "" | undefined;
	onChange: (value: Option) => void;
	options: readonly Option[];
	optionLabel?: (option: Option) => ReactNode;
	optionClassName?: string;
	placeholder?: string;
	clearLabel?: string;
	onClear?: () => void;
	emptyText?: string;
	hint?: string;
	align?: ComponentProps<typeof SelectContent>["align"];
}> &
	Omit<ComponentProps<typeof SelectTrigger>, "value" | "onChange" | "children">;

export function OptionSelect<Option extends SelectOption>({
	value,
	onChange,
	options,
	optionLabel = String,
	optionClassName,
	placeholder = "Velg",
	clearLabel,
	onClear,
	emptyText,
	hint,
	align,
	className,
	...trigger
}: OptionSelectProps<Option>) {
	const selected = value === undefined ? "" : String(value);
	const control = (
		<SelectTrigger {...trigger} className={cn("w-full", optionClassName, className)}>
			<SelectValue placeholder={placeholder} />
		</SelectTrigger>
	);
	return (
		<Select
			value={clearLabel && !selected ? CLEARED : selected}
			onValueChange={(next) => {
				if (next === CLEARED) return onClear?.();
				const option = options.find((candidate) => String(candidate) === next);
				if (option !== undefined) onChange(option);
			}}
		>
			{hint ? <ActionHint hint={hint}>{control}</ActionHint> : control}
			<SelectContent align={align}>
				{clearLabel && <SelectItem value={CLEARED}>{clearLabel}</SelectItem>}
				{options.map((option) => (
					<SelectItem key={String(option)} value={String(option)} className={optionClassName}>
						{optionLabel(option)}
					</SelectItem>
				))}
				{options.length === 0 && emptyText && (
					<p className="px-2 py-1.5 text-sm text-muted-foreground">{emptyText}</p>
				)}
			</SelectContent>
		</Select>
	);
}
