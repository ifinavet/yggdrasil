"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	type ChecklistPhase,
	type ChecklistStep,
	eventTextComplete,
	helperConfirmation,
} from "@workspace/shared/events/checklist";
import {
	DAY_MS,
	EVENT_PLANNING,
	eventPlanningAt,
	feedbackOpensAt,
	feedbackRoundAt,
	formatOsloDate,
	REMINDER_DAYS,
} from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { type Preloaded, useMutation, usePreloadedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { toast } from "sonner";
import { useMinute } from "@/hooks/use-minute";
import { type ChecklistMilestone, EventChecklist } from "./event-checklist";

type ChecklistEvent = FunctionReturnType<typeof api.events.queries.getEvent>;

export function EventChecklistPanel({
	preloadedEvent,
}: Readonly<{ preloadedEvent: Preloaded<typeof api.events.queries.getEvent> }>) {
	return <EventChecklistFor event={usePreloadedQuery(preloadedEvent)} />;
}

export function EventChecklistById({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const event = useQuery(api.events.queries.getEvent, { identifier: eventId });
	return event ? <EventChecklistFor event={event} /> : <Skeleton className="h-64 rounded-lg" />;
}

function EventChecklistFor({ event }: Readonly<{ event: ChecklistEvent }>) {
	const now = useMinute();
	const campaign = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, {
		eventId: event._id,
	});
	const completed = new Set(event.completedChecklistSteps ?? []);
	if (eventTextComplete(event)) completed.add("description");
	else completed.delete("description");
	const [saving, setSaving] = useState(false);
	const setStep = useMutation(api.events.mutations.setChecklistStep);
	const day = (at: number) => formatOsloDate(at, "d. MMM");
	const eventDay = formatOsloDate(event.eventStart, "yyyy-MM-dd");
	const today = formatOsloDate(now, "yyyy-MM-dd");
	let currentPhase: ChecklistPhase = "planning";
	if (now >= event.registrationOpens) currentPhase = "registration";
	if (now >= event.eventStart - 7 * DAY_MS) currentPhase = "preparation";
	if (today === eventDay) currentPhase = "event";
	if (today > eventDay) currentPhase = "followup";
	const date = (at: number) => `${day(at)} (uke ${formatOsloDate(at, "I")})`;
	const relativeDate = (at: number) => {
		const days = Math.round(
			(Date.parse(formatOsloDate(at, "yyyy-MM-dd")) - Date.parse(today)) / DAY_MS,
		);
		let relative = `for ${Math.abs(days)} dager siden`;
		if (days === 0) relative = "i dag";
		else if (days === 1) relative = "i morgen";
		else if (days > 0) relative = `om ${days} dager`;
		return `${date(at)}, ${relative}`;
	};
	const opensAt = campaign?.opensAt ?? feedbackOpensAt(event.eventStart);
	const closesAt = campaign?.closesAt ?? feedbackRoundAt(opensAt, 14);
	let reminders: string[];
	if (event.externalEvent) reminders = ["Ingen deltakerpåminnelser ved ekstern påmelding."];
	else
		reminders = [
			`${day(eventPlanningAt(event.eventStart, EVENT_PLANNING.reminderReviewDaysBefore))}: Påminnelsesmailen er klar. Legg inn tilleggsinformasjon og send den.`,
		];
	let feedback: string[];
	if (campaign === undefined) feedback = ["Henter utsendelsesplan …"];
	else if (!campaign || campaign.status === "cancelled")
		feedback = [campaign?.failure ?? "Tilbakemeldingsskjema er ikke planlagt."];
	else
		feedback = [
			`${day(opensAt)} kl. ${formatOsloDate(opensAt, "HH:mm")}: Systemet sender tilbakemeldingsskjema til fremmøtte.`,
			...REMINDER_DAYS.map(
				(round, index) =>
					`${day(feedbackRoundAt(opensAt, round))}: Systemet sender purring nr. ${index + 1} til dem som ikke har svart.`,
			),
			`${day(closesAt)}: Systemet lager rapporten. Sendes til bedriften etter din godkjenning.`,
		];
	const isPastDay = (at: number) => formatOsloDate(at, "yyyy-MM-dd") < today;
	const milestones: ChecklistMilestone[] = [
		{
			id: "planning",
			date: `${date(feedbackRoundAt(event.eventStart, -35))} – ${date(feedbackRoundAt(event.eventStart, -28))}`,
			overdue: isPastDay(feedbackRoundAt(event.eventStart, -28)),
		},
		{
			id: "registration",
			date: relativeDate(event.registrationOpens),
			overdue: now > event.registrationOpens,
		},
		{
			id: "preparation",
			date: relativeDate(event.eventStart - 2 * DAY_MS),
			overdue: isPastDay(event.eventStart - 2 * DAY_MS),
			automation: reminders,
		},
		{
			id: "event",
			date: relativeDate(event.eventStart),
			overdue: isPastDay(event.eventStart),
			automation: [
				...(campaign && campaign.status !== "cancelled"
					? [
							`${day(opensAt)} kl. ${formatOsloDate(opensAt, "HH:mm")}: Systemet sender tilbakemeldingsskjema til fremmøtte.`,
						]
					: []),
			],
		},
		{
			id: "followup",
			date: `${date(opensAt)} – ${date(closesAt)}`,
			automation: feedback,
		},
	];
	const toggleStep = async (stepId: ChecklistStep, checked: boolean) => {
		setSaving(true);
		try {
			await setStep({ eventId: event._id, stepId, completed: checked });
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke lagre sjekklisten."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<EventChecklist
			currentPhase={currentPhase}
			helpersLabel={helperConfirmation(
				event.organizers
					.filter((organizer) => organizer.role === "medhjelper")
					.map((organizer) => organizer.name),
			)}
			milestones={milestones}
			completed={completed}
			saving={saving}
			onToggle={(stepId, checked) => void toggleStep(stepId, checked)}
		/>
	);
}
