"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	type ChecklistPhase,
	type ChecklistStep,
	formatHelperConfirmation,
	getCompletedSteps,
	getPhaseDueDates,
} from "@workspace/shared/events/checklist";
import {
	DATE_PATTERNS,
	DAY_MS,
	EVENT_PLANNING,
	formatOsloDate,
	getEventPlanningTime,
	getFeedbackOpening,
	getFeedbackRoundTime,
	getOsloDay,
	REMINDER_DAYS,
} from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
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
	return <EventChecklistContent event={usePreloadedQuery(preloadedEvent)} />;
}

export function EventChecklistById({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const event = useQuery(api.events.queries.getEvent, { identifier: eventId });
	return event ? (
		<EventChecklistContent event={event} />
	) : (
		<LoadingRegion label="Laster sjekklisten">
			<ListSkeleton rows={5} />
		</LoadingRegion>
	);
}

function EventChecklistContent({ event }: Readonly<{ event: ChecklistEvent }>) {
	const now = useMinute();
	const campaign = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, {
		eventId: event._id,
	});
	const completed = getCompletedSteps(event);
	const dueDates = getPhaseDueDates(event);
	const [saving, setSaving] = useState(false);
	const setStep = useMutation(api.events.mutations.setChecklistStep);
	const formatDay = (at: number) => formatOsloDate(at, DATE_PATTERNS.shortDate);
	const eventDay = getOsloDay(event.eventStart);
	const today = getOsloDay(now);
	let currentPhase: ChecklistPhase = "planning";
	if (now >= event.registrationOpens) currentPhase = "registration";
	if (now >= event.eventStart - 7 * DAY_MS) currentPhase = "preparation";
	if (today === eventDay) currentPhase = "event";
	if (today > eventDay) currentPhase = "followup";
	const formatDayWithWeek = (at: number) => `${formatDay(at)} (uke ${formatOsloDate(at, "I")})`;
	const formatRelativeDate = (at: number) => {
		const days = Math.round((Date.parse(getOsloDay(at)) - Date.parse(today)) / DAY_MS);
		let relative = `for ${Math.abs(days)} dager siden`;
		if (days === 0) relative = "i dag";
		else if (days === 1) relative = "i morgen";
		else if (days > 0) relative = `om ${days} dager`;
		return `${formatDayWithWeek(at)}, ${relative}`;
	};
	const opensAt = campaign?.opensAt ?? getFeedbackOpening(event.eventStart);
	const closesAt = campaign?.closesAt ?? dueDates.followup;
	let reminders: string[];
	if (event.externalEvent) reminders = ["Ingen deltakerpåminnelser ved ekstern påmelding."];
	else
		reminders = [
			`${formatDay(getEventPlanningTime(event.eventStart, EVENT_PLANNING.reminderReviewDaysBefore))}: Påminnelsesmailen er klar. Legg inn tilleggsinformasjon og send den.`,
		];
	let feedback: string[];
	if (campaign === undefined) feedback = ["Henter utsendelsesplan …"];
	else if (!campaign || campaign.status === "cancelled")
		feedback = [campaign?.failure ?? "Tilbakemeldingsskjema er ikke planlagt."];
	else
		feedback = [
			`${formatDay(opensAt)} kl. ${formatOsloDate(opensAt, DATE_PATTERNS.time)}: Systemet sender tilbakemeldingsskjema til fremmøtte.`,
			...REMINDER_DAYS.map(
				(round, index) =>
					`${formatDay(getFeedbackRoundTime(opensAt, round))}: Systemet sender purring nr. ${index + 1} til dem som ikke har svart.`,
			),
			`${formatDay(closesAt)}: Systemet lager rapporten. Sendes til bedriften etter din godkjenning.`,
		];
	const isPastDay = (at: number) => getOsloDay(at) < today;
	const milestones: ChecklistMilestone[] = [
		{
			id: "planning",
			date: `${formatDayWithWeek(getFeedbackRoundTime(event.eventStart, -35))} – ${formatDayWithWeek(dueDates.planning)}`,
			overdue: isPastDay(dueDates.planning),
		},
		{
			id: "registration",
			date: formatRelativeDate(event.registrationOpens),
			overdue: now > event.registrationOpens,
		},
		{
			id: "preparation",
			date: formatRelativeDate(dueDates.preparation),
			overdue: isPastDay(dueDates.preparation),
			automation: reminders,
		},
		{
			id: "event",
			date: formatRelativeDate(event.eventStart),
			overdue: isPastDay(event.eventStart),
			automation: [
				...(campaign && campaign.status !== "cancelled"
					? [
							`${formatDay(opensAt)} kl. ${formatOsloDate(opensAt, DATE_PATTERNS.time)}: Systemet sender tilbakemeldingsskjema til fremmøtte.`,
						]
					: []),
			],
		},
		{
			id: "followup",
			date: `${formatDayWithWeek(opensAt)} – ${formatDayWithWeek(closesAt)}`,
			automation: feedback,
		},
	];
	const toggleStep = async (stepId: ChecklistStep, checked: boolean) => {
		setSaving(true);
		try {
			await setStep({ eventId: event._id, stepId, completed: checked });
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke lagre sjekklisten."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<EventChecklist
			currentPhase={currentPhase}
			helpersLabel={formatHelperConfirmation(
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
