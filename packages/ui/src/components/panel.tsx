import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import type { ReactNode } from "react";

export function Panel({
	title,
	aside,
	description,
	className,
	children,
}: Readonly<{
	title?: ReactNode;
	aside?: ReactNode;
	description?: ReactNode;
	className?: string;
	children: ReactNode;
}>) {
	return (
		<Box className={cn("flex min-w-0 flex-col", className)}>
			{title && (
				<div className="wrap-anywhere border-b px-4 py-3.5">
					<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-semibold">
						{title}
						{aside}
					</div>
					{description && <p className="mt-1 text-caption text-muted-foreground">{description}</p>}
				</div>
			)}
			{children}
		</Box>
	);
}

export function PanelBody({
	className,
	children,
}: Readonly<{ className?: string; children: ReactNode }>) {
	return <div className={cn("p-4", className)}>{children}</div>;
}

export function PanelNote({ children }: Readonly<{ children: ReactNode }>) {
	return <span className="font-normal text-caption text-muted-foreground">{children}</span>;
}
