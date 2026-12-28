"use client";

import { Field, FieldLabel } from "@workspace/ui/components/field";
import { OptionSelect } from "@workspace/ui/components/option-select";

const NO_REASON = "none";

export function ReasonSelect<Reason extends string>({
	id,
	label,
	labels,
	value,
	onChange,
}: Readonly<{
	id: string;
	label: string;
	labels: Record<Reason, string>;
	value: Reason | undefined;
	onChange: (reason: Reason | undefined) => void;
}>) {
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<OptionSelect
				id={id}
				value={value}
				placeholder="Velg årsak"
				onChange={(next) => onChange(next === NO_REASON ? undefined : next)}
				options={[NO_REASON, ...(Object.keys(labels) as Reason[])]}
				optionLabel={(reason) => (reason === NO_REASON ? "Ingen årsak" : labels[reason])}
			/>
		</Field>
	);
}
