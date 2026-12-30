import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { isMissingDocumentError } from "@workspace/shared/utils";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import type { Preloaded } from "convex/react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import {
	ApplicationPage,
	ApplicationSkeleton,
} from "@/components/semester-planning/application/application-page";

export const metadata: Metadata = {
	title: "Søknad",
};

export const instant = false;

export default function ApplicationRoute({
	params,
}: Readonly<{
	params: Promise<{ id: string }>;
}>) {
	return (
		<Suspense fallback={<ApplicationSkeleton />}>
			<LoadedApplication params={params} />
		</Suspense>
	);
}

async function LoadedApplication({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
	const [{ id }, token] = await Promise.all([params, getAuthToken()]);
	if (!(await fetchQuery(api.semesterPlanning.access.getPlanningRights, {}, { token })).canPlan) {
		redirect("/semesterplan");
	}

	let preloadedDetails: Preloaded<typeof api.semesterPlanning.applications.queries.get>;
	try {
		preloadedDetails = await preloadQuery(
			api.semesterPlanning.applications.queries.get,
			{ applicationId: id as Id<"companyApplications"> },
			{ token },
		);
	} catch (error) {
		if (isMissingDocumentError(error)) notFound();
		throw error;
	}

	return <ApplicationPage preloadedDetails={preloadedDetails} />;
}
