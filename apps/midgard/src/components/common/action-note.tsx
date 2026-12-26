import { Button } from "@workspace/ui/components/button";
import { Note } from "@workspace/ui/components/note";
import { Info } from "lucide-react";
import type { ReactNode } from "react";

export function ActionNote({
	message,
	children,
}: Readonly<{ message: string; children: ReactNode }>) {
	return (
		<Note
			tone="warn"
			icon={Info}
			role="status"
			className="bg-warning-surface text-warning-surface-foreground sm:items-center sm:[&>svg]:mt-0"
		>
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<p>{message}</p>
				<Button size="sm" asChild className="self-start sm:self-auto">
					{children}
				</Button>
			</div>
		</Note>
	);
}
