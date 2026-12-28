"use client";

import { OptionSelect } from "@workspace/ui/components/option-select";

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
		<OptionSelect
			value={value ?? NONE}
			onChange={(next) => onChange(next === NONE ? null : next)}
			options={options.map((option) => option.value ?? NONE)}
			optionLabel={(next) => options.find((option) => (option.value ?? NONE) === next)?.label}
			size="sm"
			aria-label={label}
			className="h-7 w-fit max-w-full gap-1.5 px-2 text-caption"
		/>
	);
}
