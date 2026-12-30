import { buildPlaceholderKeys } from "@workspace/shared/utils";
import {
	ActionsSkeleton,
	FieldSkeleton,
	LoadingRegion,
} from "@workspace/ui/components/loading-skeletons";
import { Separator } from "@workspace/ui/components/separator";

export function EventFormSkeleton() {
	return (
		<LoadingRegion label="Laster arrangementet" className="space-y-6">
			<FieldSkeleton />
			<Separator />
			<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
				{buildPlaceholderKeys("event-detail", 6).map((key) => (
					<FieldSkeleton key={key} />
				))}
			</div>
			<Separator />
			<div className="grid gap-4 sm:grid-cols-2">
				<FieldSkeleton />
				<FieldSkeleton />
			</div>
			<Separator />
			<FieldSkeleton controlClassName="h-16" />
			<FieldSkeleton controlClassName="h-40" />
			<ActionsSkeleton count={2} />
		</LoadingRegion>
	);
}
