import { clamp } from "@workspace/shared/utils";

const formatPosition = (share: number) => `${clamp(share, 0, 1) * 100}%`;

export function BarTrack({
	start = 0,
	width,
	height,
	color = "var(--primary-text)",
	marker,
}: Readonly<{
	start?: number;
	width: number;
	height: number;
	color?: string;
	marker?: number;
}>) {
	return (
		<div className="relative rounded-[3px] bg-muted" style={{ height }}>
			<i
				className="absolute inset-y-0 rounded-r-[3px]"
				style={{ left: formatPosition(start), width: formatPosition(width), background: color }}
			/>
			{marker !== undefined && (
				<b
					className="absolute -top-1 -bottom-1 w-0 border-l-[1.5px] border-dashed border-foreground"
					style={{ left: formatPosition(marker) }}
				/>
			)}
		</div>
	);
}
