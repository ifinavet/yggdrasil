"use node";

import { calendar, type calendar_v3 } from "@googleapis/calendar";
import {
	GOOGLE_CALENDAR_API_URL,
	GOOGLE_CALENDAR_DEFAULT_SCOPES,
} from "@workspace/shared/constants";
import { convertLocalDateTime, isIntervalCovered, OSLO_TIME_ZONE } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { hashSha256 } from "../lib/tokens";
import { buildDirectoryUrl, type GoogleConfig, isWorkspaceEmail } from "./config";
import { createGoogleAuth } from "./google";

const TIMEOUT_MS = 15_000;
const MAX_PAGES = 20;

export function readCalendarScope() {
	const scopes = process.env.GOOGLE_CALENDAR_SCOPES?.trim();
	return scopes || GOOGLE_CALENDAR_DEFAULT_SCOPES;
}

export class GoogleCalendarError extends ConvexError<string> {}

type Calendar = calendar_v3.Schema$CalendarListEntry & { id: string };
type Busy = Readonly<{ start: string; end: string }>;
export type CalendarEvent = calendar_v3.Schema$Event & {
	id: string;
	calendarTimeZone?: string;
};

export type BusyInterval = Readonly<{ start: number; end: number }>;
export type OwnedAdmissionEvent = Readonly<{
	eventId: string;
	interviewId: string;
	periodId: string;
}>;

function isOwnedAdmissionEvent(
	event: CalendarEvent,
	ownedEvents: ReadonlyMap<string, OwnedAdmissionEvent> | undefined,
) {
	const interviewId = event.extendedProperties?.shared?.navetAdmissionsInterviewId;
	if (!interviewId) return false;
	const owner = ownedEvents?.get(interviewId);
	return (
		owner?.eventId === event.id &&
		owner?.periodId === event.extendedProperties?.shared?.navetAdmissionsPeriodId
	);
}

function calculateBusyInterval(event: CalendarEvent): BusyInterval {
	const start = parseEventTime(event.start, event.calendarTimeZone);
	const end = parseEventTime(event.end, event.calendarTimeZone);
	if (end <= start)
		throw new GoogleCalendarError("Google Calendar returnerte en ugyldig hendelse.");
	return { start, end };
}

function parseEventTime(
	value: calendar_v3.Schema$EventDateTime | undefined,
	calendarTimeZone?: string,
) {
	let time = value?.dateTime ? Date.parse(value.dateTime) : Number.NaN;
	try {
		if (value?.date && calendarTimeZone)
			time = convertLocalDateTime(value.date, "00:00", calendarTimeZone);
	} catch {
		time = Number.NaN;
	}
	if (!Number.isFinite(time))
		throw new GoogleCalendarError("Google Calendar returnerte en ugyldig hendelsestid.");
	return time;
}

export function findExternalBusyIntervals(
	events: readonly CalendarEvent[],
	ownedEvents?: ReadonlyMap<string, OwnedAdmissionEvent>,
) {
	return events.flatMap((event): BusyInterval[] => {
		if (
			event.status === "cancelled" ||
			event.transparency === "transparent" ||
			isOwnedAdmissionEvent(event, ownedEvents)
		)
			return [];
		return [calculateBusyInterval(event)];
	});
}

export async function readExternalBusy(
	client: Pick<ReturnType<typeof createCalendarClient>, "queryBusyTimes" | "listEvents">,
	calendarIds: string[],
	timeMin: string,
	timeMax: string,
	ownedEvents: ReadonlyMap<string, OwnedAdmissionEvent>,
): Promise<BusyInterval[][]> {
	const calendars = await client.queryBusyTimes(calendarIds, timeMin, timeMax);
	return Promise.all(
		calendarIds.map(async (calendarId) => {
			const busy = calendars[calendarId]?.busy;
			if (!busy)
				throw new GoogleCalendarError(
					"En valgt Google-kalender kan ikke leses. Kontroller kalenderens tilgang.",
				);
			if (!busy.length) return [];
			const events = await client.listEvents(calendarId, timeMin, timeMax);
			const externalBusy = findExternalBusyIntervals(events, ownedEvents);
			const eventIntervals = findExternalBusyIntervals(events);
			if (
				busy.some((busyRange) => {
					const interval = { start: Date.parse(busyRange.start), end: Date.parse(busyRange.end) };
					return (
						!Number.isFinite(interval.start) ||
						!Number.isFinite(interval.end) ||
						interval.end <= interval.start ||
						!isIntervalCovered(eventIntervals, interval)
					);
				})
			)
				throw new GoogleCalendarError(
					"En valgt Google-kalender har opptattstatus som ikke kan kontrolleres.",
				);
			return externalBusy;
		}),
	);
}

export function isOverlappingBusy(interval: BusyInterval, start: number, end: number) {
	return interval.start < end && start < interval.end;
}

export function getStatusCode(error: unknown): number | undefined {
	if (!error || typeof error !== "object") return;
	const candidate = error as { code?: unknown; response?: { status?: unknown } };
	if (typeof candidate.response?.status === "number") return candidate.response.status;
	return typeof candidate.code === "number" ? candidate.code : undefined;
}

function buildCalendarError(error: unknown, action: string): GoogleCalendarError {
	const status = getStatusCode(error);
	return new GoogleCalendarError(
		status
			? `Google Calendar svarte ${status} da vi skulle ${action}.`
			: `Fikk ikke kontakt med Google Calendar da vi skulle ${action}.`,
	);
}

async function loadAllPages<T>(
	load: (pageToken?: string) => Promise<{ data: { items?: T[]; nextPageToken?: string | null } }>,
	action: string,
): Promise<T[]> {
	const items: T[] = [];
	let pageToken: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		try {
			const { data } = await load(pageToken);
			items.push(...(data.items ?? []));
			pageToken = data.nextPageToken ?? undefined;
			if (!pageToken) return items;
		} catch (error) {
			throw buildCalendarError(error, action);
		}
	}
	throw new GoogleCalendarError("Google Calendar returnerte for mange sider.");
}

export function createCalendarClient(config: GoogleConfig | null, subject: string) {
	if (!config)
		throw new ConvexError("Google Calendar mangler tjenestekonto eller Workspace-konfigurasjon.");
	if (!isWorkspaceEmail(subject, config.domain))
		throw new ConvexError("Intervjueren mangler en Navet Workspace-konto for kalenderdelegering.");
	const auth = createGoogleAuth(config, subject, readCalendarScope());
	const client = calendar({
		version: "v3",
		auth,
		rootUrl: buildDirectoryUrl(GOOGLE_CALENDAR_API_URL),
		timeout: TIMEOUT_MS,
		fetchImplementation: globalThis.fetch,
	});

	return {
		async listCalendars(): Promise<Calendar[]> {
			const calendars = await loadAllPages(
				(pageToken) => client.calendarList.list({ maxResults: 250, pageToken }),
				"lese kalenderlisten",
			);
			return calendars.filter((item): item is Calendar => Boolean(item.id));
		},

		async queryBusyTimes(calendarIds: string[], timeMin: string, timeMax: string) {
			if (!calendarIds.length)
				throw new GoogleCalendarError("Velg minst én kalender per intervjuer.");
			let body: calendar_v3.Schema$FreeBusyResponse;
			try {
				const { data } = await client.freebusy.query({
					requestBody: {
						timeMin,
						timeMax,
						timeZone: OSLO_TIME_ZONE,
						items: calendarIds.map((id) => ({ id })),
					},
				});
				body = data;
			} catch (error) {
				throw buildCalendarError(error, "lese opptattstatus");
			}
			const readableCalendars: Record<string, { busy: Busy[] }> = {};
			for (const id of calendarIds) {
				const calendar = body.calendars?.[id];
				if (!calendar || calendar.errors?.length || !Array.isArray(calendar.busy)) {
					throw new GoogleCalendarError(
						"En valgt Google-kalender kan ikke leses. Kontroller kalenderens tilgang.",
					);
				}
				const busy = calendar.busy.flatMap((interval) =>
					typeof interval.start === "string" && typeof interval.end === "string"
						? [{ start: interval.start, end: interval.end }]
						: [],
				);
				if (busy.length !== calendar.busy.length)
					throw new GoogleCalendarError(
						"En valgt Google-kalender returnerte ugyldige opptattdata.",
					);
				readableCalendars[id] = { busy };
			}
			return readableCalendars;
		},

		async listEvents(
			calendarId: string,
			timeMin: string,
			timeMax: string,
		): Promise<CalendarEvent[]> {
			const events = await loadAllPages(async (pageToken) => {
				const { data } = await client.events.list({
					calendarId,
					timeMin,
					timeMax,
					singleEvents: true,
					showDeleted: false,
					maxResults: 2500,
					pageToken,
					fields:
						"timeZone,items(id,iCalUID,status,transparency,start,end,extendedProperties),nextPageToken",
				});
				return {
					data: {
						...data,
						items: data.items?.map((event) => ({
							...event,
							calendarTimeZone: data.timeZone ?? undefined,
						})),
					},
				};
			}, "lese kalenderhendelser");
			return events as CalendarEvent[];
		},

		async getEvent(calendarId: string, eventId: string): Promise<CalendarEvent | null> {
			try {
				const { data } = await client.events.get({ calendarId, eventId });
				return data as CalendarEvent;
			} catch (error) {
				if ([404, 410].includes(getStatusCode(error) ?? 0)) return null;
				throw buildCalendarError(error, "hente intervjuet");
			}
		},

		async upsertEvent(calendarId: string, eventId: string, event: Record<string, unknown>) {
			if (!/^[a-v0-9]{5,1024}$/.test(eventId))
				throw new GoogleCalendarError("Ugyldig stabil Google Calendar event-id.");
			try {
				await client.events.update({
					calendarId,
					eventId,
					sendUpdates: "all",
					requestBody: event,
				});
				return eventId;
			} catch (error) {
				if (getStatusCode(error) !== 404) throw buildCalendarError(error, "oppdatere intervjuet");
			}
			try {
				await client.events.insert({
					calendarId,
					sendUpdates: "all",
					requestBody: { ...event, id: eventId },
				});
				return eventId;
			} catch (error) {
				if (getStatusCode(error) === 409) return eventId;
				throw buildCalendarError(error, "opprette intervjuet");
			}
		},

		async cancelEvent(calendarId: string, eventId: string, sendUpdates: "all" | "none" = "all") {
			try {
				await client.events.delete({ calendarId, eventId, sendUpdates });
			} catch (error) {
				if (![404, 410].includes(getStatusCode(error) ?? 0))
					throw buildCalendarError(error, "avlyse intervjuet");
			}
		},
	};
}

export function buildCalendarEventId(key: string) {
	return hashSha256(key);
}
