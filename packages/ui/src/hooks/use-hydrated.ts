import { useSyncExternalStore } from "react";

const subscribeNoop = () => () => {};

export function useHydrated() {
	return useSyncExternalStore(
		subscribeNoop,
		() => true,
		() => false,
	);
}
