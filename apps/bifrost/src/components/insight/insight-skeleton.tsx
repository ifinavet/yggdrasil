import { Box } from "@workspace/ui/components/box";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

const ROW_WIDTHS = [72, 55, 90, 63, 80];

function BarsSkeleton({ rows }: Readonly<{ rows: number }>) {
	return (
		<Box as="section" className="min-w-0">
			<div className="px-4 pt-3.5 pb-2">
				<Skeleton className="h-3.5 w-[45%]" />
			</div>
			<div className="pb-2.5">
				{ROW_WIDTHS.slice(0, rows).map((width) => (
					<div
						key={width}
						className="grid grid-cols-[minmax(0,190px)_1fr_76px] items-center gap-3 px-4 py-1.5 max-md:grid-cols-[minmax(0,1fr)_60px] max-md:gap-y-1 max-md:px-3"
					>
						<Skeleton className="h-3" style={{ width: `${width}%` }} />
						<Skeleton className="h-3 max-md:order-last max-md:col-span-2" />
						<Skeleton className="h-3" />
					</div>
				))}
			</div>
		</Box>
	);
}

export function InsightSkeleton() {
	return (
		<LoadingRegion label="Laster innsikt" className="grid gap-4 max-md:gap-3">
			<Box as="section">
				<div className="px-4 pt-3.5 pb-2">
					<Skeleton className="h-3.5 w-[22%]" />
				</div>
				<div className="p-3">
					<Skeleton className="h-50 max-md:h-35" />
				</div>
			</Box>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<BarsSkeleton rows={5} />
				<BarsSkeleton rows={3} />
				<BarsSkeleton rows={4} />
				<BarsSkeleton rows={4} />
			</div>
		</LoadingRegion>
	);
}
