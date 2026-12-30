import {
	ActionsSkeleton,
	FieldSkeleton,
	LoadingRegion,
} from "@workspace/ui/components/loading-skeletons";
import { Separator } from "@workspace/ui/components/separator";

export default function JobListingFormSkeleton({
	hasDeleteButton = false,
}: Readonly<{ hasDeleteButton?: boolean }>) {
	return (
		<LoadingRegion label="Laster skjemaet" className="space-y-6">
			<FieldSkeleton />
			<Separator />
			<div className="flex flex-col gap-4 md:flex-row">
				<FieldSkeleton />
				<FieldSkeleton />
				<FieldSkeleton />
			</div>
			<Separator />
			<FieldSkeleton controlClassName="h-16" />
			<FieldSkeleton controlClassName="h-64" />
			<ActionsSkeleton count={hasDeleteButton ? 3 : 2} />
		</LoadingRegion>
	);
}
