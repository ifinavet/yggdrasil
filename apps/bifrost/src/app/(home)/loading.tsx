import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { FavoritesSkeleton } from "@/components/home/favorites-skeleton";
import { HomeLayout } from "@/components/home/home-layout";

export default function HomeLoading() {
	return (
		<HomeLayout
			title={<Skeleton className="h-9 w-80 max-w-full" />}
			events={
				<LoadingRegion label="Laster arrangementer" className="flex flex-col gap-4">
					<CardSkeleton lines={3} />
					<CardSkeleton lines={3} />
					<CardSkeleton lines={3} />
				</LoadingRegion>
			}
			favorites={<FavoritesSkeleton />}
		/>
	);
}
