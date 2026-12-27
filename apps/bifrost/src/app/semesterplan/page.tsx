import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import { Suspense } from "react";
import { SemesterPlanner } from "@/components/semester-planning/semester-planner";
import { SemesterplanBreadcrumb } from "@/components/semester-planning/semesterplan-breadcrumb";

export const instant = false;

export default function SemesterPlanPage() {
	return (
		<>
			<SemesterplanBreadcrumb />

			<Suspense fallback={<SemesterPlannerSkeleton />}>
				<LoadedSemesterPlanner />
			</Suspense>
		</>
	);
}

async function LoadedSemesterPlanner() {
	const token = await getAuthToken();
	const [rights, preloadedSemesters, preloadedPast] = await Promise.all([
		fetchQuery(api.semesterPlanning.access.myRights, {}, { token }),
		preloadQuery(api.semesterPlanning.semesters.queries.list, {}, { token }),
		preloadQuery(api.semesterPlanning.semesters.queries.listPast, {}, { token }),
	]);

	return (
		<SemesterPlanner
			preloadedSemesters={preloadedSemesters}
			preloadedPast={preloadedPast}
			canEdit={rights.canPlan}
		/>
	);
}

function SemesterPlannerSkeleton() {
	return (
		<div className="grid gap-4" aria-busy>
			<div className="flex flex-wrap gap-3">
				<Skeleton className="h-9 w-40" />
				<Skeleton className="h-9 w-80" />
			</div>
			<Skeleton className="h-96 w-full rounded-lg" />
		</div>
	);
}
