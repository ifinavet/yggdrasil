"use client";

import { Field, FieldLabel } from "@workspace/ui/components/field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";

// Radix Select rejects an empty item value, so a sentinel stands for no reason.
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
			<Select
				value={value ?? ""}
				onValueChange={(next) => onChange(next === NO_REASON ? undefined : (next as Reason))}
			>
				<SelectTrigger id={id} className="w-full">
					<SelectValue placeholder="Velg årsak" />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={NO_REASON}>Ingen årsak</SelectItem>
					{(Object.keys(labels) as Reason[]).map((reason) => (
						<SelectItem key={reason} value={reason}>
							{labels[reason]}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Field>
	);
}
