import { Spinner } from "@workspace/ui/components/spinner";

export function BusyLabel({
	busy,
	idle,
	busyText,
}: Readonly<{ busy: boolean; idle: string; busyText: string }>) {
	return busy ? (
		<span className="flex items-center">
			<Spinner aria-hidden className="mr-2" />
			{busyText}
		</span>
	) : (
		idle
	);
}
