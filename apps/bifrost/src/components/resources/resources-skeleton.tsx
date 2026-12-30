import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { LoadingRegion, SearchFieldSkeleton } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { PictureCardSkeleton } from "./picture-card-skeleton";
import { RESOURCE_GRID } from "./resource-grid-classes";

export function ResourcesSkeleton() {
	return (
		<LoadingRegion label="Laster ressurser" className="flex flex-col gap-8">
			<SearchFieldSkeleton />
			<div className="flex flex-col gap-4">
				<Skeleton className="h-7 w-32" />
				<div className={RESOURCE_GRID}>
					{buildPlaceholderKeys("resource", 6).map((key) => (
						<PictureCardSkeleton key={key} />
					))}
				</div>
			</div>
		</LoadingRegion>
	);
}
