"use client";

import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useCallback } from "react";

export function useUndoableDelete<DeletionId extends string>(
	undo: (args: { deletionId: DeletionId }) => Promise<unknown>,
) {
	return useCallback(
		async <Result extends { deletionId: DeletionId } | null>(
			message: string,
			remove: () => Promise<Result>,
		): Promise<Result> => {
			const requestedAt = Date.now();
			const result = await remove();
			if (result) {
				const { deletionId } = result;
				showUndoToast({
					message,
					expiresAt: requestedAt + UNDO_WINDOW_MS,
					undo: () => undo({ deletionId }),
				});
			}
			return result;
		},
		[undo],
	);
}
