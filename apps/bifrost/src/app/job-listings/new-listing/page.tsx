import { Suspense } from "react";
import JobListingFormSkeleton from "@/components/job-listings/job-listing-form-skeleton";
import NewJobListingForm from "./new-job-listing-form";

export default function NewListingPage() {
	return (
		<Suspense fallback={<JobListingFormSkeleton />}>
			<NewJobListingForm />
		</Suspense>
	);
}
