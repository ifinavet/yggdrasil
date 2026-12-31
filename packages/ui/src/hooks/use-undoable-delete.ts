"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useMutation } from "convex/react";
import { useCallback } from "react";

const SLOW_ANSWER_MS = 1000;

export function useUndoableDelete() {
	const undo = useMutation(api.deletions.mutations.undo);
	const timeLeftToUndo = useMutation(api.deletions.mutations.timeLeftToUndo);
	return useCallback(
		async <Result extends { deletionId: Id<"deletions"> } | null>(
			message: string,
			remove: () => Promise<Result>,
		): Promise<Result> => {
			const requestedAt = Date.now();
			const result = await remove();
			if (result) {
				const { deletionId } = result;
				const answeredAt = Date.now();
				const isSlow = answeredAt - requestedAt >= SLOW_ANSWER_MS;
				const defaultExpiresAt = answeredAt + UNDO_WINDOW_MS;
				showUndoToast({
					message,
					defaultExpiresAt,
					serverExpiresAt: isSlow
						? timeLeftToUndo({ deletionId }).then(
								(timeLeft) => Date.now() + timeLeft,
								() => defaultExpiresAt,
							)
						: undefined,
					undo: () => undo({ deletionId }),
				});
			}
			return result;
		},
		[undo, timeLeftToUndo],
	);
}
