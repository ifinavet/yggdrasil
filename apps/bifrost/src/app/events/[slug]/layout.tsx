import { headers } from "next/headers";
import { Suspense } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventPageGuide } from "@/components/events/event-guide-provider";
import { EventLinks, EventNav } from "@/components/events/event-nav";
import { EventPageSkeleton } from "@/components/events/event-page-skeleton";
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
					<EventPageSkeleton />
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
			<div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
				<div className="flex flex-wrap items-center gap-1 max-sm:w-full">
					<PageBreadcrumb trail={EVENT_TRAIL} />
					<EventGuideReplay />
					<EventLinks identifier={event_id} className="ml-auto sm:hidden" />
				</div>

				<div className="flex max-w-full min-w-0 items-center gap-1">
					<EventNav identifier={event_id} />
					<EventLinks identifier={event_id} className="max-sm:hidden" />
				</div>
			</div>

			{children}
		</EventPageGuide>
	);
}
