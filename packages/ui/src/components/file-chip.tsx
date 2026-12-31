import { Button } from "@workspace/ui/components/button";
import { Spinner } from "@workspace/ui/components/spinner";
import { FileText, X } from "lucide-react";

export function FileChip({
	name,
	pending = false,
	onRemove,
}: Readonly<{ name: string; pending?: boolean; onRemove?: () => void }>) {
	return (
		<span className="inline-flex min-h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md border bg-card pl-2 text-card-foreground text-xs">
			{pending ? (
				<Spinner aria-label="Laster opp" />
			) : (
				<FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
			)}
			<span className={onRemove ? "truncate" : "truncate pr-2"}>{name}</span>
			{onRemove && (
				<Button
					type="button"
					variant="ghost"
					size="icon-sm"
					aria-label={`Fjern ${name}`}
					onClick={onRemove}
				>
					<X />
				</Button>
			)}
		</span>
	);
}
