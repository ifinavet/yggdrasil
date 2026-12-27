import { Button } from "@workspace/ui/components/button";
import { ArrowDown, ArrowUp } from "lucide-react";

export function MoveButtons({
	name,
	isFirst,
	isLast,
	disabled,
	onMove,
}: Readonly<{
	name: string;
	isFirst: boolean;
	isLast: boolean;
	disabled: boolean;
	onMove: (offset: number) => void;
}>) {
	return (
		<div className="flex gap-1">
			<Button
				variant="ghost"
				size="icon"
				aria-label={`Flytt ${name} opp`}
				disabled={disabled || isFirst}
				onClick={() => onMove(-1)}
			>
				<ArrowUp />
			</Button>
			<Button
				variant="ghost"
				size="icon"
				aria-label={`Flytt ${name} ned`}
				disabled={disabled || isLast}
				onClick={() => onMove(1)}
			>
				<ArrowDown />
			</Button>
		</div>
	);
}
