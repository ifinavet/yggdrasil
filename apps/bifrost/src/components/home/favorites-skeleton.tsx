import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { PictureCardSkeleton } from "../resources/picture-card-skeleton";

export function FavoritesSkeleton() {
	return (
		<LoadingRegion label="Laster favoritter" className="flex flex-col gap-4">
			<PictureCardSkeleton />
			<PictureCardSkeleton />
		</LoadingRegion>
	);
}
