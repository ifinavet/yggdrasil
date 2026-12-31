import { useEffect, useState } from "react";

export function useRedirectCountdown(seconds: number, isPaused: boolean, onDone: () => void) {
	const [remaining, setRemaining] = useState(seconds);

	useEffect(() => {
		if (isPaused) return;
		if (remaining <= 0) {
			onDone();
			return;
		}
		const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
		return () => clearTimeout(timer);
	}, [isPaused, remaining, onDone]);

	return remaining;
}
