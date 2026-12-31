"use client";

import { getConvexErrorMessage } from "@workspace/shared/utils";
import { useCallback, useRef, useState } from "react";

export function useAsyncAction(onError?: (message: string) => void, allowConcurrent = false) {
	const [isPending, setIsPending] = useState(false);
	const [error, setError] = useState("");
	const isRunning = useRef(false);
	const run = useCallback(
		async <T>(
			action: () => Promise<T>,
			onSuccess?: (result: T) => void,
			fallback?: string,
		): Promise<boolean> => {
			if (isRunning.current && !allowConcurrent) return false;
			isRunning.current = true;
			setIsPending(true);
			setError("");
			try {
				const result = await action();
				onSuccess?.(result);
				return true;
			} catch (cause) {
				const message = getConvexErrorMessage(cause, fallback);
				setError(message);
				onError?.(message);
				return false;
			} finally {
				isRunning.current = false;
				setIsPending(false);
			}
		},
		[onError, allowConcurrent],
	);
	return { isPending, error, run, clearError: () => setError("") };
}
