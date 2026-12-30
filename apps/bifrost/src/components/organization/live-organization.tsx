"use client";

import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { useLingeringQueries } from "@/hooks/use-lingering-queries";
import { OrganizationSkeleton } from "./organization-skeleton";

const MEMBER_QUERIES = [
	api.auth.accessRights.currentRole,
	api.users.organization.queries.getAllInternals,
	api.users.organization.queries.getPendingMembers,
];

const ADMIN_QUERIES = [
	...MEMBER_QUERIES,
	api.iam.queries.overview,
	api.companies.queries.getMainSponsor,
	api.users.organization.former.list,
];

export function LiveOrganization({
	role,
	isAdmin,
	children,
}: Readonly<{
	role: FunctionReturnType<typeof api.auth.accessRights.currentRole>;
	isAdmin: boolean;
	children: ReactNode;
}>) {
	const router = useRouter();
	const { isAuthenticated } = useConvexAuth();
	const liveRole = useQuery(api.auth.accessRights.currentRole, isAuthenticated ? {} : "skip");
	const hasRoleChanged = liveRole !== undefined && liveRole !== role;

	useLingeringQueries(isAdmin ? ADMIN_QUERIES : MEMBER_QUERIES);
	useEffect(() => {
		if (liveRole !== undefined && liveRole !== role) router.refresh();
	}, [role, liveRole, router]);

	return hasRoleChanged ? <OrganizationSkeleton /> : children;
}
