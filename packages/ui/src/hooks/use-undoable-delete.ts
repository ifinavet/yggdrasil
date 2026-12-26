"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { showUndoToast } from "@workspace/ui/components/undo-toast";
import { useMutation } from "convex/react";
import { useCallback } from "react";

const SLOW_ANSWER_MS = 1000;

async function undoDeadline(requestedAt: number, askTimeLeft: () => Promise<number>) {
	const earliest = requestedAt + UNDO_WINDOW_MS;
	const answeredAt = Date.now();
	if (answeredAt - requestedAt < SLOW_ANSWER_MS) return earliest;
	try {
		const timeLeft = await askTimeLeft();
		return Math.max(earliest, Date.now() + timeLeft);
	} catch {
		return answeredAt + UNDO_WINDOW_MS;
	}
}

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
				void undoDeadline(requestedAt, () => timeLeftToUndo({ deletionId })).then((expiresAt) =>
					showUndoToast({ message, expiresAt, undo: () => undo({ deletionId }) }),
				);
			}
			return result;
		},
		[undo, timeLeftToUndo],
	);
}
