import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { preloadedQueryResult, preloadQuery } from "convex/nextjs";
import { ArchivedEventDetails } from "@/components/events/archive/archived-event-details";
import { EventChecklistPanel } from "@/components/events/event-checklist-panel";
import { EventPlanningPanel } from "@/components/events/event-planning-panel";
import { EventReminderBanner } from "@/components/events/event-reminder-banner";
import UpdateEventForm from "./update-event-form";

export default async function EventPage({
	params,
}: Readonly<{
	params: Promise<{ slug: string }>;
}>) {
	const { slug: identifier } = await params;

	const token = await getAuthToken();
	const preloadedEvent = await preloadQuery(api.events.queries.getEvent, { identifier }, { token });
	const event = preloadedQueryResult(preloadedEvent);

	if (event.importedTurnout) return <ArchivedEventDetails event={event} />;

	return (
		<>
			<EventReminderBanner eventId={event._id} />
			{!event.externalEvent && <EventPlanningPanel eventId={event._id} />}
			<EventChecklistPanel preloadedEvent={preloadedEvent} />
			<UpdateEventForm preloadedEvent={preloadedEvent} />
		</>
	);
}
