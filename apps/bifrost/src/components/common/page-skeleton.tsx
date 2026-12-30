import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export function PageSkeleton({ label }: Readonly<{ label?: string }>) {
	return (
		<LoadingRegion label={label} className="space-y-6">
			<Skeleton className="h-5 w-48 max-w-full" />
			<Skeleton className="h-8 w-72 max-w-full" />
			<ListSkeleton rows={6} />
		</LoadingRegion>
	);
}
