import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import CreateEventForm from "./create-event-form";

export default function NewEvent() {
	return (
		<>
			<PageBreadcrumb
				trail={[{ label: "Arrangementer", href: "/events" }, { label: "Opprett et arrangement" }]}
			/>
			<CreateEventForm />
		</>
	);
}
