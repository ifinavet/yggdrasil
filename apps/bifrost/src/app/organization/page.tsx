import { getAccessRole, getAuthToken, hasAdminRights, hasAllRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { preloadQuery } from "convex/nextjs";
import type { Metadata } from "next";
import { Suspense } from "react";
import Internals from "@/components/organization/internals/internals";
import { LiveOrganization } from "@/components/organization/live-organization";
import { OrganizationAdmin } from "@/components/organization/organization-admin";
import { OrganizationSkeleton } from "@/components/organization/organization-skeleton";
import { PageTitle } from "@/components/organization/page-title";

export const metadata: Metadata = {
	title: "Organisasjon",
};

export const unstable_dynamicStaleTime = 300;

export default function OrganizationPage() {
	return (
		<Suspense fallback={<OrganizationSkeleton />}>
			<Organization />
		</Suspense>
	);
}

async function Organization() {
	const token = await getAuthToken();
	const [role, isAdmin, internals, pendingMembers] = await Promise.all([
		getAccessRole(),
		hasAdminRights(),
		preloadQuery(api.users.organization.queries.getAllInternals, {}, { token }),
		preloadQuery(api.users.organization.queries.getPendingMembers, {}, { token }),
	]);

	const preloadedMembers = { internals, pending: pendingMembers };

	if (!isAdmin) {
		return (
			<LiveOrganization role={role} isAdmin={false}>
				<PageTitle />
				<Internals preloadedMembers={preloadedMembers} />
			</LiveOrganization>
		);
	}

	const [isSuperAdmin, preloadedAccess, preloadedMainSponsor] = await Promise.all([
		hasAllRights(),
		preloadQuery(api.iam.queries.overview, {}, { token }),
		preloadQuery(api.companies.queries.getMainSponsor),
	]);

	return (
		<LiveOrganization role={role} isAdmin>
			<OrganizationAdmin
				preloadedMembers={preloadedMembers}
				preloadedAccess={preloadedAccess}
				preloadedMainSponsor={preloadedMainSponsor}
				isSuperAdmin={isSuperAdmin}
			/>
		</LiveOrganization>
	);
}
