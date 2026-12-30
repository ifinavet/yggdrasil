import { differenceInCalendarDays, isWeekend, parseISO } from "date-fns";
import { z } from "zod";
import { isClockTime, isIsoDate } from "../time";

export const MEETING_INTERVALS = [1, 2, 4] as const;
export const NOTICE_DAYS = [3, 7, 14] as const;
export const NOTICE_TIME = "09:00";

export const DEFAULT_MEETING_TIME = "07:30";
export const DEFAULT_MEETING_ROOM = "Awk";

const MAX_SERIES_DAYS = 366;

const meetingDateSchema = z.string().refine(isIsoDate, "Velg en dato.");
const meetingTimeSchema = z.string().refine(isClockTime, "Skriv et klokkeslett, som 07:30.");
const meetingRoomSchema = z
	.string()
	.trim()
	.min(1, "Skriv hvilket rom møtet er i.")
	.max(60, "Romnavnet kan ha høyst 60 tegn.");

export const meetingPlanSchema = z.object({
	date: meetingDateSchema,
	time: meetingTimeSchema,
	room: meetingRoomSchema,
});

const buildLinkedItemSchema = (message: string) =>
	z.object({ id: z.string(), name: z.string() }).refine(({ id }) => id !== "", message);

export const meetingSettingsSchema = z
	.object({
		firstDate: meetingDateSchema,
		lastDate: meetingDateSchema,
		intervalWeeks: z.union(
			MEETING_INTERVALS.map((weeks) => z.literal(weeks)),
			"Velg hvor ofte styret møtes.",
		),
		time: meetingTimeSchema,
		room: meetingRoomSchema,
		noticeDays: z.union(
			NOTICE_DAYS.map((days) => z.literal(days)),
			"Velg når innkallingen sendes.",
		),
		channel: buildLinkedItemSchema("Velg en Slack-kanal."),
		template: buildLinkedItemSchema("Velg en mal."),
	})
	.superRefine(({ firstDate, lastDate }, context) => {
		if (!isIsoDate(firstDate) || !isIsoDate(lastDate)) return;
		const refuse = (path: string, message: string) =>
			context.addIssue({ code: "custom", path: [path], message });
		if (isWeekend(parseISO(firstDate))) refuse("firstDate", "Velg en ukedag.");
		const days = differenceInCalendarDays(parseISO(lastDate), parseISO(firstDate));
		if (days < 0) refuse("lastDate", "Siste møte må være etter det første.");
		if (days > MAX_SERIES_DAYS) refuse("lastDate", "Planlegg høyst ett år om gangen.");
	});

export type MeetingSettings = z.infer<typeof meetingSettingsSchema>;
