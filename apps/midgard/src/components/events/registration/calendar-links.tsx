"use client";

import { MIDGARD_URL } from "@workspace/shared/constants/urls";
import { Button } from "@workspace/ui/components/button";
import Image from "next/image";
import { usePostHog } from "posthog-js/react";
import { buildEventPath } from "@/lib/sitemap";
import {
	buildGoogleCalendarUrl,
	buildOutlookCalendarUrl,
	type CalendarEvent,
} from "@/utils/calendar-links";
import createCalendarEventIcs from "@/utils/ics-calendar-event";
import type { PublishedEvent } from "@/utils/published-event";

type CalendarProvider = "google" | "apple" | "outlook";

export default function CalendarLinks({
	event,
	source,
}: Readonly<{
	event: PublishedEvent;
	source: "registration-toast" | "edit-registration";
}>) {
	const posthog = usePostHog();

	const calendarEvent: CalendarEvent = {
		title: event.title,
		location: event.location,
		eventStart: event.eventStart,
		url: `${MIDGARD_URL}${buildEventPath(event)}`,
	};

	const track = (provider: CalendarProvider) =>
		posthog.capture("midgard_added-event-to-calendar", {
			site: "midgard",
			eventId: event._id,
			eventTitle: event.title,
			source,
			provider,
		});

	return (
		<div className="flex flex-wrap gap-2">
			<Button variant="outline" size="sm" asChild>
				<a
					href={buildGoogleCalendarUrl(calendarEvent)}
					target="_blank"
					rel="noopener noreferrer"
					onClick={() => track("google")}
				>
					<Image src="/calendar-logos/google-calendar.svg" alt="" width={16} height={16} />
					Google
				</a>
			</Button>
			<Button
				type="button"
				variant="outline"
				size="sm"
				onClick={() => {
					createCalendarEventIcs(event.title, event.description, event.location, event.eventStart);
					track("apple");
				}}
			>
				<Image
					src="/calendar-logos/apple.svg"
					alt=""
					width={16}
					height={16}
					className="dark:invert"
				/>
				Apple
			</Button>
			<Button variant="outline" size="sm" asChild>
				<a
					href={buildOutlookCalendarUrl(calendarEvent)}
					target="_blank"
					rel="noopener noreferrer"
					onClick={() => track("outlook")}
				>
					<Image src="/calendar-logos/outlook.svg" alt="" width={16} height={16} />
					Outlook
				</a>
			</Button>
		</div>
	);
}
