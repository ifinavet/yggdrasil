import { clamp } from "@workspace/shared/utils";
import { cn } from "@workspace/ui/lib/utils";

const formatSharePercent = (share: number) => `${clamp(share, 0, 1) * 100}%`;

export function BarTrack({
	start = 0,
	width,
	height,
	color,
	marker,
	isNegative = false,
}: Readonly<{
	start?: number;
	width: number;
	height: number;
	color?: string;
	marker?: number;
	isNegative?: boolean;
}>) {
	return (
		<div className="relative rounded-[3px] bg-muted" style={{ height }}>
			<i
				className={cn(
					"absolute inset-y-0 bg-primary-text",
					isNegative ? "rounded-l-[3px]" : "rounded-r-[3px]",
				)}
				style={{ left: formatSharePercent(start), width: formatSharePercent(width), background: color }}
			/>
			{marker !== undefined && (
				<b
					className="absolute -top-1 -bottom-1 w-0 border-l-[1.5px] border-dashed border-foreground"
					style={{ left: formatSharePercent(marker) }}
				/>
			)}
		</div>
	);
}
