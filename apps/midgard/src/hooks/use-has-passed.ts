"use client";

import { DAY_MS } from "@workspace/shared/time";
import { useEffect, useState } from "react";

export function watchDeadline(timestamp: number, onChange: (hasPassed: boolean) => void) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const checkDeadline = () => {
		const remaining = timestamp - Date.now();
		onChange(remaining <= 0);
		if (remaining > 0) timer = setTimeout(checkDeadline, Math.min(remaining, DAY_MS));
	};
	checkDeadline();
	return () => clearTimeout(timer);
}

export function useHasPassed(timestamp: number) {
	const [hasPassed, setHasPassed] = useState(false);
	useEffect(() => watchDeadline(timestamp, setHasPassed), [timestamp]);
	return hasPassed;
}
