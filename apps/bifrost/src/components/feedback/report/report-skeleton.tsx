import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";

export const REPORT_LAYOUT = "mx-auto grid w-full max-w-4xl gap-6";

export const ReportRowsSkeleton = () => (
	<LoadingRegion label="Laster rapporten" className="grid gap-7 py-4">
		{buildPlaceholderKeys("report-row", 6).map((key) => (
			<Skeleton key={key} className="h-7" />
		))}
	</LoadingRegion>
);

export const ReportSkeleton = () => (
	<div className={REPORT_LAYOUT}>
		<Skeleton className="h-9 w-56" />
		<ReportRowsSkeleton />
	</div>
);
