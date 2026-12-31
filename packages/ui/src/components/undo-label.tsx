import { Undo2 } from "lucide-react";

export function UndoLabel({ children = "Angre" }: Readonly<{ children?: string }>) {
	return (
		<span className="flex items-center gap-2">
			<Undo2 className="size-4" aria-hidden />
			{children}
		</span>
	);
}
