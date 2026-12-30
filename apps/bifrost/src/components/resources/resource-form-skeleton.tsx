import {
	ActionsSkeleton,
	FieldSkeleton,
	LoadingRegion,
} from "@workspace/ui/components/loading-skeletons";

export function ResourceFormSkeleton() {
	return (
		<LoadingRegion label="Laster skjemaet" className="space-y-6">
			<div className="flex flex-col gap-4 md:flex-row">
				<FieldSkeleton />
				<FieldSkeleton />
			</div>
			<div className="flex flex-col gap-4 md:flex-row">
				<FieldSkeleton />
				<FieldSkeleton />
			</div>
			<FieldSkeleton controlClassName="h-16" />
			<FieldSkeleton controlClassName="h-[50vh]" />
			<ActionsSkeleton count={2} />
		</LoadingRegion>
	);
}
