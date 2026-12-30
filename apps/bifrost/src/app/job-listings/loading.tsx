import { Box } from "@workspace/ui/components/box";
import {
	LoadingRegion,
	SearchFieldSkeleton,
	TableSkeleton,
} from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function JobListingsLoading() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Stillingsannonser" }]} />
			<LoadingRegion label="Laster stillingsannonser" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-2">
					<Skeleton className="h-8 w-44" />
					<span className="flex-1" />
					<SearchFieldSkeleton />
					<Skeleton className="h-9 w-60" />
				</div>
				<Box className="overflow-hidden">
					<TableSkeleton columns={3} rows={6} />
				</Box>
			</LoadingRegion>
		</>
	);
}
