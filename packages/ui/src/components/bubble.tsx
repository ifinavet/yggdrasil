import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

export function Bubble({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"wrap-anywhere w-fit max-w-[85%] whitespace-pre-wrap rounded-xl bg-primary px-3 py-2 text-primary-foreground text-sm leading-relaxed",
				className,
			)}
			{...props}
		/>
	);
}
