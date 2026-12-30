import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { ResourcesSkeleton } from "@/components/resources/resources-skeleton";

export default function ResourcesLoading() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Ressurser" }]} />
			<Skeleton className="h-9 w-44 self-end" />
			<ResourcesSkeleton />
		</>
	);
}
