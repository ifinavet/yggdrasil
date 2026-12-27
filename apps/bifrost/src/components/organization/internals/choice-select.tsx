import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

const CLEARED = " ";
const OPTION = "max-sm:min-h-11";

export type Choices = Readonly<{
	choices: readonly string[];
	clearLabel?: string;
	emptyText?: string;
	choiceClassName?: string;
}>;

export function ChoiceSelect({
	value,
	onChange,
	choices,
	clearLabel,
	emptyText,
	choiceClassName,
	className,
	...trigger
}: Readonly<{ value: string; onChange: (value: string) => void }> &
	Choices &
	Omit<ComponentProps<typeof SelectTrigger>, "value" | "onChange">) {
	return (
		<Select
			value={clearLabel && !value ? CLEARED : value}
			onValueChange={(next) => onChange(next.trim())}
		>
			<SelectTrigger {...trigger} className={cn("w-full", choiceClassName, className)}>
				<SelectValue placeholder="Velg" />
			</SelectTrigger>
			<SelectContent>
				{clearLabel && (
					<SelectItem value={CLEARED} className={OPTION}>
						{clearLabel}
					</SelectItem>
				)}
				{choices.map((choice) => (
					<SelectItem key={choice} value={choice} className={cn(OPTION, choiceClassName)}>
						{choice}
					</SelectItem>
				))}
				{choices.length === 0 && (
					<p className="px-2 py-1.5 text-sm text-muted-foreground">{emptyText}</p>
				)}
			</SelectContent>
		</Select>
	);
}
