"use client";

import { SegmentedControl, SegmentedControlItem } from "@workspace/ui/components/segmented-control";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

const ALL_VALUE = "all";

export const FilterSegments = ({
	options,
	value,
	onChange,
	className,
	...controlProps
}: Readonly<
	Omit<ComponentProps<typeof SegmentedControl>, "value" | "onValueChange" | "onChange"> & {
		options: readonly { value: string; label: string }[];
		value: string | undefined;
		onChange: (value: string | undefined) => void;
	}
>) => (
	<SegmentedControl
		value={value ?? ALL_VALUE}
		onValueChange={(nextValue) => onChange(nextValue === ALL_VALUE ? undefined : nextValue)}
		className={cn("flex w-fit flex-wrap", className)}
		{...controlProps}
	>
		{[{ value: ALL_VALUE, label: "Alle" }, ...options].map((option) => (
			<SegmentedControlItem key={option.value} value={option.value} className="max-sm:min-w-11 max-sm:px-2">
				{option.label}
			</SegmentedControlItem>
		))}
	</SegmentedControl>
);
