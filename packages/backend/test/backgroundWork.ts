type Timer = ReturnType<typeof setTimeout>;
type Backend = { finishInProgressScheduledFunctions: () => Promise<void> };

const startTimer = globalThis.setTimeout.bind(globalThis);
const pendingTimers = new Set<Timer>();
const backends = new Set<Backend>();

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

export function trackBackend(backend: Backend) {
	backends.add(backend);
}

export async function stopBackgroundWork() {
	do {
		for (const timer of pendingTimers) clearTimeout(timer);
		pendingTimers.clear();
		await Promise.all([...backends].map((backend) => backend.finishInProgressScheduledFunctions()));
	} while (pendingTimers.size > 0);
	backends.clear();
}
