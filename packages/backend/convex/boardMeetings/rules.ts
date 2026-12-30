import { addIsoDays, NOTICE_TIME } from "@workspace/shared/board-meetings";
import { convertOsloDateTime } from "@workspace/shared/time";
import type { Doc } from "../_generated/dataModel";

export type Meeting = Doc<"boardMeetings">;
export type Settings = Doc<"boardMeetingSettings">;
export type Plan = Pick<Meeting, "date" | "time" | "room" | "cancelled" | "secretary">;
export type NoticeKind = "invitation" | "change" | "cancellation";

export function toPlan({ date, time, room, cancelled, secretary }: Plan): Plan {
	return { date, time, room, ...(cancelled && { cancelled }), ...(secretary && { secretary }) };
}

export function isSamePlan(a: Plan, b: Plan) {
	return (
		a.date === b.date &&
		a.time === b.time &&
		a.room === b.room &&
		a.secretary === b.secretary &&
		Boolean(a.cancelled) === Boolean(b.cancelled)
	);
}

export function calculateStartTime({ date, time }: Plan) {
	return convertOsloDateTime(date, time);
}

export function calculateNoticeDate({ date }: Plan, { noticeDays }: Settings) {
	return addIsoDays(date, -noticeDays);
}

export function findPendingNotice(
	meeting: Meeting,
	settings: Settings,
	collision: string | undefined,
	now: number,
): NoticeKind | null {
	if ((meeting.announceAfter ?? 0) > now) return null;
	const { announced } = meeting;
	if (announced) {
		if (Math.max(calculateStartTime(announced), calculateStartTime(meeting)) <= now) return null;
		if (isSamePlan(announced, meeting)) return null;
		return meeting.cancelled ? "cancellation" : "change";
	}
	if (meeting.cancelled || collision || calculateStartTime(meeting) <= now) return null;
	const dueAt = convertOsloDateTime(calculateNoticeDate(meeting, settings), NOTICE_TIME);
	return dueAt <= now ? "invitation" : null;
}
