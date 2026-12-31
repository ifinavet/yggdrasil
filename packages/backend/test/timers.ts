type Timer = ReturnType<typeof setTimeout>;

const startTimer = globalThis.setTimeout.bind(globalThis);
const pendingTimers = new Set<Timer>();

globalThis.setTimeout = ((
	callback: (...args: unknown[]) => void,
	delay?: number,
	...args: unknown[]
) => {
	const timer = startTimer(() => {
		pendingTimers.delete(timer);
		callback(...args);
	}, delay);
	pendingTimers.add(timer);
	return timer;
}) as typeof setTimeout;

export async function cancelPendingTimers() {
	while (pendingTimers.size > 0) {
		for (const timer of pendingTimers) clearTimeout(timer);
		pendingTimers.clear();
		await new Promise((resolve) => startTimer(resolve, 0));
	}
}
