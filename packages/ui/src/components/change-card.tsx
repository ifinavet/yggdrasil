import { Box } from "@workspace/ui/components/box";
import { cn } from "@workspace/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

export function OldValue({ className, ...props }: ComponentProps<"del">) {
	return <del className={cn("text-muted-foreground", className)} {...props} />;
}

export function NewValue({ className, ...props }: ComponentProps<"ins">) {
	return <ins className={cn("no-underline", className)} {...props} />;
}

export function ChangeCard({
	title,
	changes,
	isExpanded = false,
	children,
}: Readonly<{
	title: string;
	changes: readonly { label: string; from?: string; to: ReactNode }[];
	isExpanded?: boolean;
	children?: ReactNode;
}>) {
	return (
		<Box as="section" aria-label={title} className="wrap-anywhere grid grid-cols-1 gap-3 p-4 text-sm">
			<p className="font-medium">{title}</p>
			<dl className="grid grid-cols-1 gap-2.5">
				{changes.map(({ label, from, to }) => (
					<div key={label}>
						<dt className="text-caption text-muted-foreground">{label}</dt>
						<dd
							className={cn(
								"grid grid-cols-1 gap-0.5 whitespace-pre-wrap",
								!isExpanded && "max-h-64 overflow-y-auto",
							)}
						>
							{from && <OldValue>{from}</OldValue>}
							<NewValue>{to}</NewValue>
						</dd>
					</div>
				))}
			</dl>
			{children}
		</Box>
	);
}
