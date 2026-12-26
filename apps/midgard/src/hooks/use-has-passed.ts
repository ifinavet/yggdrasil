"use client";

import { DAY_MS } from "@workspace/shared/time";
import { useEffect, useState } from "react";

export function watchUntilPassed(timestamp: number, onChange: (hasPassed: boolean) => void) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const check = () => {
		const remaining = timestamp - Date.now();
		onChange(remaining <= 0);
		if (remaining > 0) timer = setTimeout(check, Math.min(remaining, DAY_MS));
	};
	check();
	return () => clearTimeout(timer);
}

export function useHasPassed(timestamp: number) {
	const [hasPassed, setHasPassed] = useState(false);
	useEffect(() => watchUntilPassed(timestamp, setHasPassed), [timestamp]);
	return hasPassed;
}
