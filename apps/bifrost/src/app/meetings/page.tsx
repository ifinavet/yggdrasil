import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { MeetingOverview } from "@/components/meetings/meeting-overview";

export const instant = false;

export default function MeetingsPage() {
	return (
		<>
			<PageBreadcrumb className="mb-4" trail={[{ label: "Møter" }]} />
			<MeetingOverview />
		</>
	);
}
