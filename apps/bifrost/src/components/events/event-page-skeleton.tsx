import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { SIDE_COLUMNS } from "@/components/common/layout-classes";
import { EventFormSkeleton } from "./event-form/event-form-skeleton";

const EventSideSkeleton = () => (
	<LoadingRegion label="Laster status og steg" className="grid gap-8">
		<Skeleton className="h-10 xl:h-40" />
		<div className="grid gap-3 max-xl:hidden">
			{buildPlaceholderKeys("event-step", 6).map((key) => (
				<Skeleton key={key} className="h-6" />
			))}
		</div>
	</LoadingRegion>
);

export function EventPageSkeleton() {
	return (
		<div className={SIDE_COLUMNS}>
			<div className="min-w-0 xl:order-2">
				<EventSideSkeleton />
			</div>
			<EventFormSkeleton />
		</div>
	);
}
