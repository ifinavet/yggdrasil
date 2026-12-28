import { api } from "@workspace/backend/convex/api";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { formatSemesterDay } from "@workspace/shared/time";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useMutation } from "convex/react";
import type { BoardMember, Meeting } from "./meeting-overview";
import type { Plan } from "./plan-form";

export function useMeetingEdits({ _id: meetingId, date, time, room }: Meeting) {
	const reschedule = useMutation(api.boardMeetings.meetings.reschedule);
	const setSecretary = useMutation(api.boardMeetings.meetings.setSecretary);
	const cancel = useMutation(api.boardMeetings.meetings.cancel);
	const undo = useMutation(api.boardMeetings.meetings.undo);

	function offerUndo(message: string) {
		showUndoToast({
			id: meetingId,
			message,
			latestExpiry: Date.now() + UNDO_WINDOW_MS,
			undo: () => undo({ meetingId }),
		});
	}

	return {
		async changePlan(changes: Partial<Plan>) {
			await reschedule({ meetingId, date, time, room, ...changes });
			offerUndo(
				changes.date
					? `Møtet er flyttet til ${formatSemesterDay(changes.date, "longNoYear")}.`
					: "Møtet er endret.",
			);
		},
		async chooseSecretary({ userId, name }: BoardMember) {
			await setSecretary({ meetingId, userId });
			offerUndo(`${name} er referent.`);
		},
		async cancelMeeting() {
			await cancel({ meetingId });
			offerUndo("Møtet er avlyst.");
		},
	};
}
