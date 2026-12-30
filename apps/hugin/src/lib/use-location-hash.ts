import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
	window.addEventListener("hashchange", onChange);
	return () => window.removeEventListener("hashchange", onChange);
}

export function useLocationHash<T extends string | null>(serverHash: T): string | T {
	return useSyncExternalStore<string | T>(
		subscribe,
		() => window.location.hash,
		() => serverHash,
	);
}
