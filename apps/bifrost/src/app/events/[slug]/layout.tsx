import { headers } from "next/headers";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventFormSkeleton } from "@/components/events/event-form/event-form-skeleton";
import { EventPageGuide } from "@/components/events/event-guide-provider";
import { EventNav } from "@/components/events/event-nav";
import { EventGuideReplay } from "@/components/events/guide";

const EVENT_TRAIL = [
	{ label: "Arrangementer", href: "/events" },
	{ label: "Administrer arrangementet" },
];

type LayoutProps = Readonly<{ children: React.ReactNode }>;

export default function Layout({ children }: LayoutProps) {
	return (
		<Suspense
			fallback={
				<>
					<PageBreadcrumb trail={EVENT_TRAIL} />
					<EventFormSkeleton />
				</>
			}
		>
			<EventLayout>{children}</EventLayout>
		</Suspense>
	);
}

async function EventLayout({ children }: LayoutProps) {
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
					<PageBreadcrumb trail={EVENT_TRAIL} />
					<EventGuideReplay />
				</div>

				<EventNav identifier={event_id} />
			</div>

			{children}
		</EventPageGuide>
	);
}
