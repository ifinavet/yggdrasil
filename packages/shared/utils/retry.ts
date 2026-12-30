import { ConvexError } from "convex/values";

const RETRY_DELAY_MS = 1000;

type RetryOptions = Readonly<{
	maxTries: number;
	delayMs?: number;
	canRetry?: (error: unknown) => boolean;
}>;

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isUnexpectedError = (error: unknown) => !(error instanceof ConvexError);

export async function retry<T>(
	run: (tries: number) => Promise<T>,
	{ maxTries, delayMs = RETRY_DELAY_MS, canRetry = isUnexpectedError }: RetryOptions,
): Promise<T> {
	for (let tries = 1; ; tries++)
		try {
			return await run(tries);
		} catch (error) {
			if (tries >= maxTries || !canRetry(error)) throw error;
			await delay(tries * delayMs);
		}
}
