import { Suspense } from "react";
import { InsightPage } from "@/components/insight/insight-page";
import { InsightSkeleton } from "@/components/insight/insight-skeleton";

export const instant = false;

export default function EngagementPage() {
	return (
		<Suspense fallback={<InsightSkeleton />}>
			<InsightPage />
		</Suspense>
	);
}
