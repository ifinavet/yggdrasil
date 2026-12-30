import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { cn } from "@workspace/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function StatusCard({
	icon: Icon,
	destructive,
	title,
	description,
	className,
	children,
}: Readonly<{
	icon: LucideIcon;
	destructive?: boolean;
	title: string;
	description?: string;
	className?: string;
	children: ReactNode;
}>) {
	return (
		<div className={cn("grid h-[calc(100vh-6rem)] place-content-center bg-background p-4", className)}>
			<Card className="w-full max-w-lg">
				<CardHeader className="text-center">
					<div
						className={cn(
							"mx-auto mb-4 flex size-16 items-center justify-center rounded-full",
							destructive ? "bg-danger-surface text-danger-surface-foreground" : "bg-muted text-muted-foreground",
						)}
					>
						<Icon className="size-8" />
					</div>
					<CardTitle className="text-2xl font-bold">{title}</CardTitle>
					{description && <CardDescription className="text-base">{description}</CardDescription>}
				</CardHeader>
				<CardContent className="space-y-6 text-center">{children}</CardContent>
			</Card>
		</div>
	);
}
