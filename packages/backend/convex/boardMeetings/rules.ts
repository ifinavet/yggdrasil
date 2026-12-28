import { addIsoDays, NOTICE_TIME } from "@workspace/shared/board-meetings";
import { osloDateTimeToEpoch } from "@workspace/shared/time";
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

export function startEpoch({ date, time }: Plan) {
	return osloDateTimeToEpoch(date, time);
}

export function noticeDate({ date }: Plan, { noticeDays }: Settings) {
	return addIsoDays(date, -noticeDays);
}

export function pendingNotice(
	meeting: Meeting,
	settings: Settings,
	collision: string | undefined,
	now: number,
): NoticeKind | null {
	if ((meeting.announceAfter ?? 0) > now) return null;
	const { announced } = meeting;
	if (announced) {
		if (Math.max(startEpoch(announced), startEpoch(meeting)) <= now) return null;
		if (isSamePlan(announced, meeting)) return null;
		return meeting.cancelled ? "cancellation" : "change";
	}
	if (meeting.cancelled || collision || startEpoch(meeting) <= now) return null;
	const dueAt = osloDateTimeToEpoch(noticeDate(meeting, settings), NOTICE_TIME);
	return dueAt <= now ? "invitation" : null;
}
