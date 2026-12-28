"use client";

import type { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate, MINUTE_MS } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { type Preloaded, usePreloadedQuery } from "convex/react";
import { CalendarDays, Globe, IdCard, MapPin, Users, Utensils } from "lucide-react";
import { useEffect, useState } from "react";
import { useHasPassed } from "@/hooks/use-has-passed";
import { countdownLabel, spotsLabel } from "@/utils/event-availability";
import type { PublishedEvent } from "@/utils/published-event";
import { registrationClosedLabel } from "@/utils/registration-closed";
import QRCode from "./registration/qr-code";
import RegistrationButton from "./registration/registration-button";
import type { EventRegistrationSummary } from "./registration/registration-summary";
import ReminderInfo from "./registration/reminder-info";
import WaitlistPosition from "./registration/waitlist-position";

function useHasMounted() {
	const [hasMounted, setHasMounted] = useState(false);
	useEffect(() => setHasMounted(true), []);
	return hasMounted;
}

export function EventMetadata({
	preloadedEvent,
	preloadedRegistrationSummary,
}: Readonly<{
	preloadedEvent: Preloaded<typeof api.events.queries.getEvent>;
	preloadedRegistrationSummary: Preloaded<
		typeof api.events.registrations.queries.getEventRegistrationSummary
	>;
}>) {
	const event = usePreloadedQuery(preloadedEvent);
	const registrationSummary = usePreloadedQuery(preloadedRegistrationSummary);
	const hasMounted = useHasMounted();

	const availableSpots = Math.max(
		0,
		event.participationLimit - registrationSummary.registeredCount,
	);
	const countdown = hasMounted ? countdownLabel(event.eventStart, Date.now()) : null;

	return (
		<div>
			<div className="grid h-80 grid-cols-2 grid-rows-3 items-center justify-start gap-4 rounded-xl bg-primary px-10 py-6 hyphens-auto text-primary-foreground md:px-16 md:py-8 dark:text-primary-foreground">
				<p className="flex items-center gap-2 font-semibold text-pretty md:text-lg">
					<CalendarDays className="size-6 min-w-6 md:size-8" />{" "}
					<span suppressHydrationWarning>
						{[formatOsloDate(event.eventStart, DATE_PATTERNS.weekdayDateTime), countdown]
							.filter(Boolean)
							.join(", ")}
					</span>
				</p>
				<p className="flex items-center gap-2 font-semibold md:text-lg">
					<MapPin className="size-6 min-w-6 md:size-8" /> {event.location}
				</p>
				<p className="flex items-center gap-2 font-semibold md:text-lg">
					<Utensils className="size-6 min-w-6 md:size-8" /> {event.foodName ?? "Mer info kommer"}
				</p>
				<p className="flex items-center gap-2 font-semibold md:text-lg">
					<Users className="size-6 min-w-6 md:size-8" /> {spotsLabel(availableSpots)}
				</p>
				<p className="flex items-center gap-2 font-semibold md:text-lg">
					<Globe className="size-6 min-w-6 md:size-8" /> {event.language}
				</p>
				<p className="flex items-center gap-2 font-semibold wrap-break-word md:text-lg">
					<IdCard className="size-6 min-w-6 md:size-8" /> {event.ageRestriction}
				</p>
			</div>

			<div className="-mt-6 mb-6 flex justify-center">
				<EventActionButton event={event} registrationSummary={registrationSummary} />
			</div>

			<WaitlistPosition className="mb-6" registrationSummary={registrationSummary} />

			<ReminderInfo className="mb-6" eventId={event._id} />

			{hasMounted &&
				event.eventStart - Date.now() < 60 * 60 * 1000 &&
				Date.now() - event.eventStart < 60 * 60 * 1000 && (
					<QRCode className="mb-6" registrationSummary={registrationSummary} />
				)}
		</div>
	);
}

export function EventActionButton({
	event,
	registrationSummary,
}: Readonly<{
	event: PublishedEvent;
	registrationSummary: EventRegistrationSummary;
}>) {
	const hasMounted = useHasMounted();
	const hasStarted = useHasPassed(event.eventStart);
	const editingClosed = useHasPassed(event.eventStart + 30 * MINUTE_MS);
	const availableSpots = Math.max(
		0,
		event.participationLimit - registrationSummary.registeredCount,
	);

	if (event.externalUrl && event.externalUrl.length > 0) {
		return (
			<Button
				type="button"
				className="min-h-fit w-4/5 rounded-xl bg-orange-500 py-4 text-center text-lg text-balance whitespace-normal text-primary-foreground hover:cursor-pointer hover:bg-orange-600 sm:w-3/5 sm:py-6 dark:bg-orange-400"
				asChild
			>
				<a href={event.externalUrl} target="_blank" rel="noopener noreferrer">
					Gå til arrangementets nettsted
				</a>
			</Button>
		);
	}

	const closedLabel = registrationClosedLabel(
		event,
		registrationSummary.ownRegistration?.status,
		hasStarted,
	);
	if (closedLabel) {
		return (
			<Button
				type="button"
				disabled
				className="min-h-fit w-3/4 rounded-xl bg-zinc-500 text-lg text-balance whitespace-normal text-primary-foreground disabled:opacity-100 sm:py-6 md:py-8 dark:bg-zinc-700"
			>
				{closedLabel}
			</Button>
		);
	}

	if (hasMounted && event.registrationOpens > Date.now()) {
		return (
			<Button
				type="button"
				className="min-h-fit w-3/4 rounded-xl bg-zinc-500 text-lg text-balance whitespace-normal text-primary-foreground hover:cursor-pointer hover:bg-zinc-500 sm:py-6 md:py-8 dark:bg-zinc-700"
			>
				Påmelding åpner {formatOsloDate(event.registrationOpens, DATE_PATTERNS.weekdayDateTime)}
			</Button>
		);
	}

	return (
		<RegistrationButton
			registrationSummary={registrationSummary}
			availableSpots={availableSpots}
			canUnregister={!hasStarted}
			editingClosed={editingClosed}
			event={event}
		/>
	);
}
