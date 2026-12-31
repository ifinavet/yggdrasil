"use client";

import { api } from "@workspace/backend/convex/api";
import type { EventGuideStep } from "@workspace/shared/events/guide";
import { useQuery } from "convex/react";
import { usePathname } from "next/navigation";
import { type ReactNode, useMemo } from "react";
import { EventGuideProvider } from "./guide";

function listAvailableSteps(
	page: string | undefined,
	isExternal: boolean | undefined,
): ReadonlySet<EventGuideStep> {
	if (isExternal === undefined) return new Set();
	const steps = new Set<EventGuideStep>();
	if (page === undefined) {
		steps.add("checklist");
		if (!isExternal) steps.add("registrations").add("report");
	}
	if (page === "registrations" && !isExternal) steps.add("email").add("report");
	return steps;
}

export function EventPageGuide({
	identifier,
	children,
}: Readonly<{ identifier: string; children: ReactNode }>) {
	const event = useQuery(api.events.queries.getEvent, { identifier });
	const page = usePathname().split("/")[3];
	const guideSteps = useMemo(
		() => listAvailableSteps(page, event?.externalEvent),
		[page, event?.externalEvent],
	);
	return <EventGuideProvider available={guideSteps}>{children}</EventGuideProvider>;
}
