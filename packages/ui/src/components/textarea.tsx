import { largeControl } from "@workspace/ui/components/input";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

function Textarea({
	className,
	inputSize,
	...props
}: React.ComponentProps<"textarea"> & { inputSize?: "lg" }) {
	return (
		<textarea
			data-slot='textarea'
			className={cn(
				"field-sizing-content flex min-h-16 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:aria-invalid:ring-destructive/40",
				inputSize && [
					largeControl,
					"min-h-[104px] resize-y py-[13px] leading-[1.45] max-sm:min-h-[104px]",
				],
				className,
			)}
			{...props}
		/>
	);
}

export { Textarea };
