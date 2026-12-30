import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import {
	LoadingRegion,
	SearchFieldSkeleton,
	TableSkeleton,
} from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export default function EventsLoading() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Arrangementer" }]} />
			<LoadingRegion label="Laster arrangementer">
				<div className="flex flex-wrap items-center gap-2">
					<Skeleton className="h-8 w-44" />
					<span className="flex-1" />
					<SearchFieldSkeleton />
					<Skeleton className="h-9 w-32" />
					<Skeleton className="h-9 w-52" />
				</div>

				<Skeleton className="mt-7 mb-3 h-6 w-56" />
				<div className="grid gap-6 sm:grid-cols-[repeat(auto-fill,22rem)]">
					{buildPlaceholderKeys("my-event", 3).map((key) => (
						<Skeleton key={key} className="h-28 rounded-lg" />
					))}
				</div>

				<Skeleton className="mt-7 mb-3 h-6 w-56" />
				<Box className="overflow-hidden">
					<TableSkeleton columns={4} rows={6} />
				</Box>
			</LoadingRegion>
		</>
	);
}
