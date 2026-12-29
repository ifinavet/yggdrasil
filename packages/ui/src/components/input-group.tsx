import { Textarea } from "@workspace/ui/components/textarea";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps } from "react";

export function InputGroup({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"flex w-full flex-col rounded-xl border border-input bg-card text-card-foreground shadow-xs transition-[color,box-shadow] has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-[3px] has-[textarea:focus-visible]:ring-ring/50",
				className,
			)}
			{...props}
		/>
	);
}

export function InputGroupAddon({ className, ...props }: ComponentProps<"div">) {
	return (
		<div
			className={cn(
				"flex items-center justify-between gap-2 px-3 pb-2 text-muted-foreground text-xs",
				className,
			)}
			{...props}
		/>
	);
}

export function InputGroupTextarea({ className, ...props }: ComponentProps<typeof Textarea>) {
	return (
		<Textarea
			className={cn(
				"resize-none rounded-none border-0 bg-transparent py-3 shadow-none focus-visible:ring-0 dark:bg-transparent",
				className,
			)}
			{...props}
		/>
	);
}
