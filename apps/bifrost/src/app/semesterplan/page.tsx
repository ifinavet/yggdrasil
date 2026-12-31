import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import { Suspense } from "react";
import { SemesterPlanBreadcrumb } from "@/components/semester-planning/semester-plan-breadcrumb";
import { SemesterPlanner } from "@/components/semester-planning/semester-planner";

export const instant = false;

export default function SemesterPlanPage() {
	return (
		<>
			<SemesterPlanBreadcrumb />

			<Suspense fallback={<SemesterPlannerSkeleton />}>
				<LoadedSemesterPlanner />
			</Suspense>
		</>
	);
}

async function LoadedSemesterPlanner() {
	const token = await getAuthToken();
	const [rights, preloadedSemesters] = await Promise.all([
		fetchQuery(api.semesterPlanning.access.getPlanningRights, {}, { token }),
		preloadQuery(api.semesterPlanning.semesters.queries.list, {}, { token }),
	]);

	return <SemesterPlanner preloadedSemesters={preloadedSemesters} canEdit={rights.canPlan} />;
}

function SemesterPlannerSkeleton() {
	return (
		<LoadingRegion label="Laster semesterplanen" className="grid gap-4">
			<div className="flex flex-wrap gap-3">
				<Skeleton className="h-9 w-40" />
				<Skeleton className="h-9 w-80 max-w-full" />
			</div>
			<ListSkeleton rows={6} />
		</LoadingRegion>
	);
}
