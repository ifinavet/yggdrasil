"use client";
import { Button } from "@workspace/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ReactElement } from "react";

export function ActionHint({ children, hint }: Readonly<{ children: ReactElement; hint: string }>) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent sideOffset={5} className="max-w-64 text-pretty text-primary-foreground">
				{hint}
			</TooltipContent>
		</Tooltip>
	);
}

export function ActionButton({
	hint,
	className,
	...props
}: ComponentProps<typeof Button> & { hint: string }) {
	const control = (
		<Button className={cn("disabled:pointer-events-auto", className)} {...props} />
	);
	return hint ? <ActionHint hint={hint}>{control}</ActionHint> : control;
}
