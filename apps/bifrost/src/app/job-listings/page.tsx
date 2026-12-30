import { getAuthToken, hasAdminRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { preloadQuery } from "convex/nextjs";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { JobListingsOverview } from "@/components/job-listings/overview/job-listings-overview";

export default async function JobListingsPage() {
	const token = await getAuthToken();
	const [preloadedListings, isAdmin] = await Promise.all([
		preloadQuery(api.jobListings.queries.getAll, {}, { token }),
		hasAdminRights(),
	]);

	return (
		<>
			<PageBreadcrumb trail={[{ label: "Stillingsannonser" }]} />

			<JobListingsOverview
				preloadedListings={preloadedListings}
				now={Date.now()}
				isAdmin={isAdmin}
			/>
		</>
	);
}
