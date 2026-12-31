"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { type Preloaded, useMutation, usePreloadedQuery } from "convex/react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { SIDE_COLUMNS } from "@/components/common/layout-classes";
import { useMinute } from "@/hooks/use-minute";
import { EventPlanningDialog, usePlanningMode } from "./event-planning-dialog";
import { EventReminderBox } from "./event-reminder-box";
import { EventFeedback, EventStatus } from "./event-status";
import { isEventHeld, type StepAction, type StepField } from "./steps/event-steps";
import { EventSteps } from "./steps/event-steps-panel";

function focusField(field: StepField) {
	const control = document.querySelector<HTMLElement>(
		field === "description" ? "form [contenteditable=true]" : `form [name="${field}"]`,
	);
	control?.focus({ preventScroll: true });
	control?.scrollIntoView({ block: "center", behavior: "smooth" });
}

function useReminderRetry(eventId: Id<"events">) {
	const retry = useMutation(api.events.reminders.mutations.retryEventReminder);
	const { run } = useAsyncAction(toast.error);
	return () =>
		void run(() => retry({ eventId }), undefined, "Kunne ikke sende påminnelsen. Prøv igjen.");
}

export function EventOverview({
	preloadedEvent,
	children,
}: Readonly<{
	preloadedEvent: Preloaded<typeof api.events.queries.getEvent>;
	children?: ReactNode;
}>) {
	const event = usePreloadedQuery(preloadedEvent);
	const now = useMinute();
	const { openMode } = usePlanningMode();
	const [isReminderOpen, setReminderOpen] = useState(false);
	const retryReminder = useReminderRetry(event._id);
	const isHeld = isEventHeld({ event, now });

	const performAction = (action: StepAction) => {
		switch (action.id) {
			case "prepare":
			case "review":
			case "delivery":
				return openMode(action.id);
			case "reminder":
				return setReminderOpen(true);
			case "retry":
				return retryReminder();
			case "fill":
				return focusField(action.field);
		}
	};

	return (
		<>
			<div className={SIDE_COLUMNS}>
				<aside
					aria-label="Status og steg"
					className="grid min-w-0 grid-cols-1 gap-1 xl:sticky xl:top-4 xl:order-2 xl:gap-8"
				>
					<EventStatus event={event} isHeld={isHeld} />
					<EventSteps event={event} onAction={performAction} />
					<EventFeedback event={event} isHeld={isHeld} />
				</aside>
				<div className="grid min-w-0 grid-cols-1 gap-6">
					{isReminderOpen && (
						<EventReminderBox eventId={event._id} onClose={() => setReminderOpen(false)} />
					)}
					{children}
				</div>
			</div>
			{!event.externalEvent && <EventPlanningDialog eventId={event._id} />}
		</>
	);
}
