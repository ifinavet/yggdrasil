import { api } from "@workspace/backend/convex/api";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useMutation } from "convex/react";
import type { Meeting } from "./meeting-overview";

export function useUndo(meetingId: Meeting["_id"]) {
	const undo = useMutation(api.boardMeetings.meetings.undo);
	return (message: string) =>
		showUndoToast({
			message,
			latestExpiry: Date.now() + UNDO_WINDOW_MS,
			undo: () => undo({ meetingId }),
		});
}
