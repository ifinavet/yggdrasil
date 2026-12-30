import { Heading } from "@workspace/ui/components/title";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventArchive } from "@/components/events/archive/event-archive";
import { ListingArchive } from "@/components/events/archive/listing-archive";

export const instant = false;

export default function ArchivePage() {
	return (
		<>
			<PageBreadcrumb className="mb-4" trail={[{ label: "Arkiv" }]} />
			<Heading className="mb-4">Arkiv</Heading>
			<div className="grid gap-4">
				<EventArchive />
				<ListingArchive />
			</div>
		</>
	);
}
