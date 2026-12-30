import { isValidTimeWindows, type LocalMinuteWindow } from "../time";

export type AvailabilityWindow = LocalMinuteWindow;

export const MAX_ADMISSION_AVAILABILITY_WINDOWS = 112;
export const isValidAvailability = (windows: readonly AvailabilityWindow[]) =>
	isValidTimeWindows(windows, MAX_ADMISSION_AVAILABILITY_WINDOWS);

export const AVAILABILITY_INTERVAL_MINUTES = 15;
export function hasValidHours(
	windows: readonly AvailabilityWindow[],
	hours: { dayStart: number; dayEnd: number },
) {
	return (
		isValidAvailability(windows) &&
		windows.every(
			({ start, end }) =>
				start >= hours.dayStart &&
				end <= hours.dayEnd &&
				(start - hours.dayStart) % AVAILABILITY_INTERVAL_MINUTES === 0 &&
				(end - hours.dayStart) % AVAILABILITY_INTERVAL_MINUTES === 0,
		)
	);
}
