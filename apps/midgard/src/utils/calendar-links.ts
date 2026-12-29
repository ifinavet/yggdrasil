import { buildGoogleCalendarUrl as calendarUrl } from "@workspace/shared/time";

export { toCompactUtc } from "@workspace/shared/time";
export const DEFAULT_EVENT_DURATION_MS = 4 * 60 * 60 * 1000;

export type CalendarEvent = {
	title: string;
	location: string;
	eventStart: number;
	url: string;
};

export function buildGoogleCalendarUrl(event: CalendarEvent) {
	return calendarUrl({ ...event, eventEnd: event.eventStart + DEFAULT_EVENT_DURATION_MS });
}
export function buildOutlookCalendarUrl({
	title,
	location,
	eventStart,
	url,
}: CalendarEvent): string {
	const params = new URLSearchParams({
		path: "/calendar/action/compose",
		rru: "addevent",
		subject: title,
		startdt: new Date(eventStart).toISOString(),
		enddt: new Date(eventStart + DEFAULT_EVENT_DURATION_MS).toISOString(),
		body: url,
		location,
	});
	return `https://outlook.office.com/calendar/0/deeplink/compose?${params}`;
}
