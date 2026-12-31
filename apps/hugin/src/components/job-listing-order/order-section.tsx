import { FieldSet } from "@workspace/ui/components/field";
import { Heading } from "@workspace/ui/components/title";
import { type ReactNode, useId } from "react";

export function OrderSection({
	id,
	legend,
	children,
}: Readonly<{ id?: string; legend: string; children: ReactNode }>) {
	const headingId = useId();
	return (
		<FieldSet
			id={id}
			aria-labelledby={headingId}
			className="min-w-0 gap-4 border-t pt-6 first:border-t-0 first:pt-0"
		>
			<Heading size="lg" id={headingId} className="text-primary">
				{legend}
			</Heading>
			<div className="flex w-full flex-col gap-5">{children}</div>
		</FieldSet>
	);
}
