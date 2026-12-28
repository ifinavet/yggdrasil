import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { BusyLabel } from "@/components/form-buttons";
import { ERROR_TEXT } from "./form-controls";

export function SubmitDock({
	label,
	busyLabel,
	isSubmitting,
	disabled = false,
	status,
	statusIsError = false,
	bleed = false,
}: Readonly<{
	label: string;
	busyLabel: string;
	isSubmitting: boolean;
	disabled?: boolean;
	status?: string;
	statusIsError?: boolean;
	bleed?: boolean;
}>) {
	return (
		<div
			className={cn(
				"sticky bottom-0 z-6 border-t border-border bg-[color-mix(in_oklab,var(--background)_92%,transparent)] pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur-[6px]",
				bleed && "mx-[calc(var(--page-gutter)*-1)] px-(--page-gutter) lg:mx-0 lg:px-0",
			)}
		>
			<div className="flex items-center gap-3">
				{status !== undefined && (
					<span
						role="status"
						aria-live="polite"
						className={cn(
							"text-[12.5px] font-semibold whitespace-nowrap tabular-nums",
							statusIsError ? ERROR_TEXT : "text-muted-foreground",
						)}
					>
						{status}
					</span>
				)}
				<Button type="submit" disabled={isSubmitting || disabled} size="xl" className="flex-1">
					<BusyLabel busy={isSubmitting} idle={label} busyText={busyLabel} />
				</Button>
			</div>
		</div>
	);
}
