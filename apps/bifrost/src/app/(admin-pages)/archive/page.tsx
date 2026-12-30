import { Heading } from "@workspace/ui/components/title";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventArchive } from "@/components/events/archive/event-archive";

export const instant = false;

export default function ArchivePage() {
	return (
		<>
			<PageBreadcrumb
				className="mb-4"
				trail={[{ label: "Arrangementer", href: "/events" }, { label: "Arkiv" }]}
			/>
			<Heading className="mb-4">Arkiv</Heading>
			<EventArchive />
		</>
	);
}
