import { hasAdminRights } from "@workspace/auth";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import { Skeleton } from "@workspace/ui/components/skeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AssistantPage } from "@/components/assistant/assistant-page";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NotFound from "../not-found";

export const metadata: Metadata = {
	title: "Spør Navet",
};

export const instant = false;

async function ViewerPage() {
	return <AssistantPage isAdmin={await hasAdminRights()} />;
}

export default function Page() {
	return (
		<FeatureGate feature="assistant" fallback={<NotFound />}>
			<PageBreadcrumb trail={[{ label: "Spør Navet" }]} />
			<Suspense fallback={<Skeleton className="h-96 w-full" />}>
				<ViewerPage />
			</Suspense>
		</FeatureGate>
	);
}
