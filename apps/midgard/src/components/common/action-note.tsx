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
			icon={<Info aria-hidden className="size-4 shrink-0" />}
			role="status"
			action={
				<Button size="sm" asChild>
					{children}
				</Button>
			}
		>
			{message}
		</Note>
	);
}
