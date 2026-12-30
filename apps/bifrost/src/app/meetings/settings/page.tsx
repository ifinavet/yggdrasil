import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { MeetingSettings } from "@/components/meetings/meeting-settings";

export const instant = false;

export default function MeetingSettingsPage() {
	return (
		<>
			<PageBreadcrumb
				className="mb-4"
				trail={[{ label: "Styremøter", href: "/meetings" }, { label: "Innstillinger" }]}
			/>
			<MeetingSettings />
		</>
	);
}
