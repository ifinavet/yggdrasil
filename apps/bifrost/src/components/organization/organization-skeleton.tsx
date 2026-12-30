import {
	ListSkeleton,
	LoadingRegion,
	SearchFieldSkeleton,
} from "@workspace/ui/components/loading-skeletons";
import { PageTitle } from "./page-title";

export function OrganizationSkeleton() {
	return (
		<LoadingRegion label="Laster organisasjonen" className="flex flex-col gap-4">
			<PageTitle />
			<SearchFieldSkeleton />
			<ListSkeleton rows={8} />
		</LoadingRegion>
	);
}
