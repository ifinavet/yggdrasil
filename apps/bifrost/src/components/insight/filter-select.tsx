"use client";

import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";

const NONE = "__none__";

export function FilterSelect({
	label,
	value,
	options,
	onChange,
}: Readonly<{
	label: string;
	value: string | null;
	options: readonly { value: string | null; label: string }[];
	onChange: (value: string | null) => void;
}>) {
	return (
		<Select value={value ?? NONE} onValueChange={(next) => onChange(next === NONE ? null : next)}>
			<SelectTrigger
				size="sm"
				aria-label={label}
				className="h-7 max-w-full gap-1.5 px-2 text-[13px]"
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{options.map((option) => (
					<SelectItem key={option.value ?? NONE} value={option.value ?? NONE}>
						{option.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
