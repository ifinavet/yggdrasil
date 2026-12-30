import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";

export default function NewJobListingLoading() {
	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Stillingsannonser", href: "/job-listings" },
					{ label: "Ny stillingsannonse" },
				]}
			/>

			<JobListingFormSkeleton showDeleteButton={false} />
		</>
	);
}
