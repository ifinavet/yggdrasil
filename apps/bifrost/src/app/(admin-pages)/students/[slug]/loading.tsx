import {
	FormSkeleton,
	LoadingRegion,
	TableSkeleton,
} from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export default function StudentLoading() {
	return (
		<LoadingRegion label="Laster studenten" className="flex flex-col gap-4">
			<FormSkeleton fields={5} className="max-w-5xl" />
			<Skeleton className="h-7 w-24" />
			<TableSkeleton columns={4} rows={3} />
		</LoadingRegion>
	);
}
