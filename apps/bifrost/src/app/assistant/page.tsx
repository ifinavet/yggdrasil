import type { Metadata } from "next";
import { Assistant } from "@/components/assistant/assistant";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";

export const metadata: Metadata = {
	title: "Spør Navet",
};

export const instant = false;

export default function AssistantPage() {
	return (
		<>
			<PageBreadcrumb trail={[{ label: "Spør Navet" }]} />
			<Assistant />
		</>
	);
}
