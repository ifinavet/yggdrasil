import type { Segment } from "@workspace/ui/lib/report-rows";
import { cn } from "@workspace/ui/lib/utils";

export function SegmentBar({ segments }: Readonly<{ segments: readonly Segment[] }>) {
	const filledSegments = segments.filter(({ count }) => count > 0);
	return (
		<span
			aria-hidden
			className={cn(
				"flex h-3.5 w-full gap-0.5 overflow-hidden rounded-[4px]",
				filledSegments.length === 0 && "bg-muted",
			)}
		>
			{filledSegments.map(({ id, label, count, shade }) => (
				<span
					key={id}
					title={`${label}: ${count}`}
					className="min-w-0.5 bg-primary-text"
					style={{ flexGrow: count, flexBasis: 0, opacity: shade }}
				/>
			))}
		</span>
	);
}
