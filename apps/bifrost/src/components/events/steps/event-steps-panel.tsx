"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	type ChecklistStep,
	formatHelperConfirmation,
	getCompletedSteps,
} from "@workspace/shared/events/checklist";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { useMinute } from "@/hooks/use-minute";
import { EventGuideHint } from "../guide";
import { useEventTracking } from "../use-event-tracking";
import { buildEventSteps, type StepAction } from "./event-steps";
import { StepTimeline } from "./step-views";

export type EventData = FunctionReturnType<typeof api.events.queries.getEvent>;

const StepsSkeleton = () => (
	<LoadingRegion label="Laster stegene">
		<Skeleton className="h-11 xl:h-60" />
	</LoadingRegion>
);

export function EventSteps({
	event,
	onAction,
}: Readonly<{ event: EventData; onAction?: (action: StepAction) => void }>) {
	const now = useMinute();
	const eventId = event._id;
	const planning = useQuery(
		api.events.planning.admin.get,
		event.externalEvent ? "skip" : { eventId },
	);
	const reminder = useQuery(api.events.reminders.queries.getEventReminders, { eventId });
	const delivery = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, { eventId });
	const summary = useQuery(api.events.summary.get, { eventId });
	const setStep = useMutation(api.events.mutations.setChecklistStep);
	const { isPending: isSaving, run } = useAsyncAction(toast.error);
	const track = useEventTracking(eventId);
	const isPlanningLoading = !event.externalEvent && planning === undefined;
	if (isPlanningLoading || !reminder || delivery === undefined || !summary)
		return <StepsSkeleton />;

	const steps = buildEventSteps({
		event,
		planning: planning ?? null,
		reminder,
		delivery,
		summary,
		now,
	});
	const toggleTask = (stepId: ChecklistStep, isCompleted: boolean) =>
		void run(
			() => setStep({ eventId, stepId, completed: isCompleted }),
			() => track("step_ticked", { task: stepId, isCompleted }),
			"Kunne ikke lagre avkryssingen.",
		);
	const controls = {
		eventId,
		now,
		completedTasks: getCompletedSteps(event),
		helpersLabel: formatHelperConfirmation(
			event.organizers.filter(({ role }) => role === "medhjelper").map(({ name }) => name),
		),
		isSaving,
		canActInPlace: onAction !== undefined,
		onOpen: ({ id, kind }) => track("step_opened", { step: id, kind }),
		onToggle: toggleTask,
		onAction: ({ id }, action) => {
			track("step_action_used", { step: id, action: action.id });
			onAction?.(action);
		},
	} satisfies Parameters<typeof StepTimeline>[0]["controls"];
	return (
		<EventGuideHint step="checklist">
			<section aria-label="Steg" className="min-w-0">
				<StepTimeline steps={steps} controls={controls} />
			</section>
		</EventGuideHint>
	);
}

export function EventStepsById({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const event = useQuery(api.events.queries.getEvent, { identifier: eventId });
	return event ? <EventSteps event={event} /> : <StepsSkeleton />;
}
