import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";

export function EmptyState({
	title,
	action,
	className,
	children,
}: Readonly<{ title?: string; action?: ReactNode; className?: string; children?: ReactNode }>) {
	return (
		<Box
			tone="plain"
			className={cn(
				"wrap-anywhere grid justify-items-center gap-1.5 border-dashed p-8 text-center text-muted-foreground text-sm",
				className,
			)}
		>
			{title && <p className="font-semibold text-base text-foreground">{title}</p>}
			{children && <p className="max-w-prose">{children}</p>}
			{action && <div className="mt-2.5 flex flex-wrap justify-center gap-2">{action}</div>}
		</Box>
	);
}
