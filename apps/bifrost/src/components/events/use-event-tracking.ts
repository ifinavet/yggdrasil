import type { Id } from "@workspace/backend/convex/dataModel";
import { usePostHog } from "posthog-js/react";

type TrackedAction =
	| "step_opened"
	| "step_ticked"
	| "step_action_used"
	| "assistant_asked"
	| "registrations_opened"
	| "report_row_opened"
	| "report_answer_toggled"
	| "report_tool_opened"
	| "report_closed_early"
	| "report_previewed"
	| "report_sent"
	| "report_revoked";

export function useEventTracking(eventId: Id<"events">) {
	const postHog = usePostHog();
	return (action: TrackedAction, details: Record<string, string | boolean> = {}) =>
		postHog.capture(`bifrost-event_${action}`, { site: "bifrost", eventId, ...details });
}
