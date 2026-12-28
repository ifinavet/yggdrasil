import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

const largeControl =
	"h-auto min-h-[50px] rounded-xl bg-card px-[14px] max-sm:min-h-[50px] md:text-[15px] dark:bg-card";

function Input({
	className,
	type,
	inputSize,
	...props
}: React.ComponentProps<"input"> & { inputSize?: "lg" }) {
	return (
		<input
			type={type}
			data-slot="input"
			className={cn(
				"h-9 max-sm:min-h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs outline-none transition-[color,box-shadow] selection:bg-primary selection:text-primary-foreground file:inline-flex file:h-7 file:border-0 file:bg-transparent file:font-medium file:text-foreground file:text-sm placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30",
				"focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
				"aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
				inputSize && largeControl,
				className,
			)}
			{...props}
		/>
	);
}

export { Input, largeControl };
