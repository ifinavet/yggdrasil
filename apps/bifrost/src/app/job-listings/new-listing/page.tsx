import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NewJobListingForm from "./new-job-listing-form";

export default function NewListingPage() {
	return (
		<>
			<PageBreadcrumb
				trail={[
					{ label: "Stillingsannonser", href: "/job-listings" },
					{ label: "Opprett ny stillingsannonse" },
				]}
			/>

			<Suspense fallback={null}>
				<NewJobListingForm />
			</Suspense>
		</>
	);
}
