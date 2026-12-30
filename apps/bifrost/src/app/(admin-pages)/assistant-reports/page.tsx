import { FeatureGate } from "@workspace/ui/components/feature-gate";
import type { Metadata } from "next";
import { AssistantReports } from "@/components/assistant-reports/assistant-reports";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NotFound from "../../not-found";

export const metadata: Metadata = {
	title: "Meldte feil",
};

export const instant = false;

export default function Page() {
	return (
		<FeatureGate feature="assistant" fallback={<NotFound />}>
			<PageBreadcrumb trail={[{ label: "Meldte feil" }]} />
			<AssistantReports />
		</FeatureGate>
	);
}
