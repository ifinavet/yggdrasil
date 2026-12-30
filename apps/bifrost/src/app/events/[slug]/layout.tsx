import { headers } from "next/headers";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventPageGuide } from "@/components/events/event-guide-provider";
import { EventNav } from "@/components/events/event-nav";
import { EventGuideReplay } from "@/components/events/guide";

export default async function Layout({
	children,
}: Readonly<{
	readonly children: React.ReactNode;
}>) {
	const path = (await headers()).get("x-pathname")?.split("/");
	if (!path) {
		throw new Error("Invalid path");
	}

	const event_id = path?.[2] ?? "";
	if (!event_id) {
		throw new Error("Invalid event ID");
	}

	return (
		<EventPageGuide identifier={event_id}>
			<div className="flex flex-wrap items-center justify-between gap-y-2">
				<div className="flex items-center gap-1">
					<PageBreadcrumb
						trail={[
							{ label: "Arrangementer", href: "/events" },
							{ label: "Administrer arrangementet" },
						]}
					/>
					<EventGuideReplay />
				</div>

				<EventNav identifier={event_id} />
			</div>

			{children}
		</EventPageGuide>
	);
}
