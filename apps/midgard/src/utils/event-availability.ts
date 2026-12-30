import { formatDistanceStrict } from "date-fns";
import { nb } from "date-fns/locale";

export function formatSpotsLabel(availableSpots: number): string {
	return `${availableSpots} ${availableSpots === 1 ? "plass" : "plasser"} igjen`;
}

export function formatCountdownLabel(eventStart: number, now: number): string | null {
	if (eventStart <= now) return null;
	return formatDistanceStrict(eventStart, now, { addSuffix: true, locale: nb });
}
