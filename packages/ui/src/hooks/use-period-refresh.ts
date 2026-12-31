"use client";

import { useEffect } from "react";

const MAX_TIMEOUT_MS = 2_147_483_647;

export function usePeriodRefresh(
	period: { applicationStartAt: number; applicationEndAt: number } | null | undefined,
	currentTime: number,
	setCurrentTime: (value: number) => void,
) {
	useEffect(() => {
		if (!period) return;
		const boundary =
			currentTime < period.applicationStartAt
				? period.applicationStartAt
				: period.applicationEndAt + 1;
		if (boundary <= currentTime) return;
		const timer = window.setTimeout(
			() => setCurrentTime(Date.now()),
			Math.min(boundary - currentTime, MAX_TIMEOUT_MS),
		);
		return () => window.clearTimeout(timer);
	}, [currentTime, period, setCurrentTime]);
}
