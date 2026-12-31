import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { preloadedQueryResult, preloadQuery } from "convex/nextjs";
import { ArchivedEventDetails } from "@/components/events/archive/archived-event-details";
import { EventOverview } from "@/components/events/event-overview";
import UpdateEventForm from "./update-event-form";

export default async function EventPage({
	params,
}: Readonly<{
	params: Promise<{ slug: string }>;
}>) {
	const { slug } = await params;

	const token = await getAuthToken();
	const preloadedEvent = await preloadQuery(
		api.events.queries.getEvent,
		{ identifier: slug },
		{ token },
	);
	const event = preloadedQueryResult(preloadedEvent);

	if (event.importedTurnout) return <ArchivedEventDetails event={event} />;

	return (
		<EventOverview preloadedEvent={preloadedEvent}>
			<UpdateEventForm preloadedEvent={preloadedEvent} />
		</EventOverview>
	);
}
