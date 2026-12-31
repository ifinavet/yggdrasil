import { Spinner } from "@workspace/ui/components/spinner";

export function BusyLabel({
	isBusy,
	idle,
	busyText,
}: Readonly<{ isBusy: boolean; idle: string; busyText: string }>) {
	return isBusy ? (
		<span className="flex items-center">
			<Spinner aria-hidden className="mr-2" />
			{busyText}
		</span>
	) : (
		idle
	);
}
