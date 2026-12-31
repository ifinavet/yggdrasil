import { api } from "@workspace/backend/convex/api";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { formatDay } from "@workspace/shared/time";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useMutation } from "convex/react";
import type { BoardMember, Meeting } from "./meeting-overview";
import type { MeetingPlan } from "./plan-form";

export function useMeetingEdits({ _id: meetingId, date, time, room }: Meeting) {
	const reschedule = useMutation(api.boardMeetings.meetings.reschedule);
	const setSecretary = useMutation(api.boardMeetings.meetings.setSecretary);
	const cancel = useMutation(api.boardMeetings.meetings.cancel);
	const undo = useMutation(api.boardMeetings.meetings.undo);

	function showUndo(message: string) {
		showUndoToast({
			id: meetingId,
			message,
			defaultExpiresAt: Date.now() + UNDO_WINDOW_MS,
			undo: () => undo({ meetingId }),
		});
	}

	return {
		async changePlan(changes: Partial<MeetingPlan>) {
			await reschedule({ meetingId, date, time, room, ...changes });
			showUndo(
				changes.date
					? `Møtet er flyttet til ${formatDay(changes.date, "longNoYear")}.`
					: "Møtet er endret.",
			);
		},
		async chooseSecretary({ userId, name }: BoardMember) {
			await setSecretary({ meetingId, userId });
			showUndo(`${name} er referent.`);
		},
		async cancelMeeting() {
			await cancel({ meetingId });
			showUndo("Møtet er avlyst.");
		},
	};
}
