import { getAuthToken, hasAdminRights, hasAllRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { preloadQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import Internals from "@/components/organization/internals/internals";
import { OrganizationAdmin } from "@/components/organization/organization-admin";
import { PageTitle } from "@/components/organization/page-title";

export const metadata: Metadata = {
	title: "Organisasjon",
};

export default function OrganizationPage() {
	return (
		<Suspense fallback={<Skeleton className="h-96 w-full" />}>
			<Organization />
		</Suspense>
	);
}

async function Organization() {
	const token = await getAuthToken();
	const [isAdmin, internals, pending] = await Promise.all([
		hasAdminRights(),
		preloadQuery(api.users.organization.queries.getAllInternals, {}, { token }),
		preloadQuery(api.users.organization.queries.getPendingMembers, {}, { token }),
	]);

	const preloadedMembers = { internals, pending };

	if (!isAdmin) {
		return (
			<>
				<PageTitle />
				<Internals preloadedMembers={preloadedMembers} />
			</>
		);
	}

	const [isSuperAdmin, preloadedAccess, preloadedMainSponsor] = await Promise.all([
		hasAllRights(),
		preloadQuery(api.iam.queries.overview, {}, { token }),
		preloadQuery(api.companies.queries.getMainSponsor),
	]);

	return (
		<OrganizationAdmin
			preloadedMembers={preloadedMembers}
			preloadedAccess={preloadedAccess}
			preloadedMainSponsor={preloadedMainSponsor}
			isSuperAdmin={isSuperAdmin}
		/>
	);
}
