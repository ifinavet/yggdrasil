import type { Id } from "@workspace/backend/convex/dataModel";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";
import EditJobListingForm from "./edit-job-listing-form";

export default async function EditJobListingPage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"jobListings"> }>;
}>) {
	const { slug: listingId } = await params;

	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Stillingsannonser", href: "/job-listings" },
					{ label: "Rediger stillingsannonse" },
				]}
			/>

			<Suspense fallback={<JobListingFormSkeleton showDeleteButton={true} />}>
				<EditJobListingForm listingId={listingId} />
			</Suspense>
		</>
	);
}
