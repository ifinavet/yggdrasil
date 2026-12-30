import { ASSISTANT_TITLE } from "@workspace/shared/constants";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import type { Metadata } from "next";
import { AssistantPage } from "@/components/assistant/assistant-page";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import NotFound from "../not-found";

export const metadata: Metadata = {
	title: ASSISTANT_TITLE,
};

export const instant = false;

export default function Page() {
	return (
		<FeatureGate feature="assistant" fallback={<NotFound />}>
			<PageBreadcrumb trail={[{ label: ASSISTANT_TITLE }]} />
			<AssistantPage />
		</FeatureGate>
	);
}
