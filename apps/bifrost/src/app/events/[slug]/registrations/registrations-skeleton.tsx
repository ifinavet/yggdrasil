import { Box } from "@workspace/ui/components/box";
import { LoadingRegion, TableSkeleton } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export function RegistrationsSkeleton() {
	return (
		<LoadingRegion label="Laster påmeldte">
			<div className="flex justify-between">
				<Skeleton className="h-9 w-48" />
				<Skeleton className="h-9 w-28" />
			</div>
			<Skeleton className="mt-4 mb-2 h-8 w-32" />
			<Box tone="plain" className="overflow-clip">
				<TableSkeleton columns={5} rows={8} />
			</Box>
		</LoadingRegion>
	);
}
