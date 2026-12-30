import { MINUTE_MS } from "@workspace/shared/time";

export function calculateSlackRetryDelayMs(failures: number) {
	return Math.min(15 * MINUTE_MS, 2 ** Math.min(failures, 4) * MINUTE_MS);
}
