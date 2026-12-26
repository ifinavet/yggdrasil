"use client";

import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useCallback } from "react";

// The browser clock may be off, so the server time only counts within what the request timing allows.
function undoDeadline(undoUntil: number, requestedAt: number, answeredAt: number) {
	const earliest = requestedAt + UNDO_WINDOW_MS;
	const latest = answeredAt + UNDO_WINDOW_MS;
	return Math.min(Math.max(undoUntil, earliest), latest);
}

export function useUndoableDelete<DeletionId extends string>(
	undo: (args: { deletionId: DeletionId }) => Promise<unknown>,
) {
	return useCallback(
		async <Result extends { deletionId: DeletionId; undoUntil: number } | null>(
			message: string,
			remove: () => Promise<Result>,
		): Promise<Result> => {
			const requestedAt = Date.now();
			const result = await remove();
			if (result) {
				const { deletionId, undoUntil } = result;
				showUndoToast({
					message,
					expiresAt: undoDeadline(undoUntil, requestedAt, Date.now()),
					undo: () => undo({ deletionId }),
				});
			}
			return result;
		},
		[undo],
	);
}
