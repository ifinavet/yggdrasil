import { Skeleton } from "@workspace/ui/components/skeleton";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";

export default function EditJobListingLoading() {
	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Stillingsannonser", href: "/job-listings" },
					{ label: <Skeleton className="h-4 w-32" /> },
				]}
			/>

			<JobListingFormSkeleton showDeleteButton={true} />
		</>
	);
}
