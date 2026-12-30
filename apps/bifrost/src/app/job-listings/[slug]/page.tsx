import type { Id } from "@workspace/backend/convex/dataModel";
import { Suspense } from "react";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";
import EditJobListingForm from "./edit-job-listing-form";

export default async function EditJobListingPage({
	params,
}: Readonly<{
	params: Promise<{ slug: Id<"jobListings"> }>;
}>) {
	const { slug: listingId } = await params;

	return (
		<Suspense fallback={<JobListingFormSkeleton hasDeleteButton />}>
			<EditJobListingForm listingId={listingId} />
		</Suspense>
	);
}
