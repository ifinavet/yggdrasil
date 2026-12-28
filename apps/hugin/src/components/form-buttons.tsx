import { cn } from "@workspace/ui/lib/utils";

export function Spinner({ className }: Readonly<{ className?: string }>) {
	return (
		<span
			aria-hidden
			className={cn(
				"mr-2 inline-block size-4 animate-spin rounded-full border-2 border-[color-mix(in_oklab,currentColor_35%,transparent)] border-t-current align-[-3px]",
				className,
			)}
		/>
	);
}

export function BusyLabel({
	busy,
	idle,
	busyText,
}: Readonly<{ busy: boolean; idle: string; busyText: string }>) {
	return busy ? (
		<span className="flex items-center">
			<Spinner />
			{busyText}
		</span>
	) : (
		idle
	);
}
