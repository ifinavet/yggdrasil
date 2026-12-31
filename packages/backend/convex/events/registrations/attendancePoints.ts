import { DAY_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { listActivePoints } from "../../points/queries";

export const ATTENDANCE_POINTS = { confirmed: 0, late: 1, no_show: 2 } as const;

export const isLateSelfUnregistration = (
	{ userId, status }: Doc<"registrations">,
	{ eventStart }: Doc<"events">,
	actor: Id<"users">,
	at: number,
) => userId === actor && status === "registered" && eventStart - at < DAY_MS;

export function formatAttendancePointsReason(
	status: "late" | "no_show",
	eventTitle: string | undefined,
) {
	return status === "late"
		? `Du fikk 1 prikk for å være for sen til arrangementet "${eventTitle}".`
		: `Du fikk 2 prikker for å ikke møte til arrangementet "${eventTitle}".`;
}

export async function listAttendancePoints(
	ctx: QueryCtx,
	{ _id, attendanceStatus }: Doc<"registrations">,
	studentId: Id<"students">,
	eventTitle: string | undefined,
) {
	const points = await ctx.db
		.query("points")
		.withIndex("by_registrationId_removedAt", (q) =>
			q.eq("registrationId", _id).eq("removedAt", undefined),
		)
		.take(10);
	if (points.length > 0 || !attendanceStatus || attendanceStatus === "confirmed") return points;
	const legacyReason = formatAttendancePointsReason(attendanceStatus, eventTitle);
	const studentPoints = await listActivePoints(ctx, studentId);
	const legacyPoint = studentPoints.find(
		(point) =>
			point.registrationId === undefined &&
			point.reason === legacyReason &&
			point.severity === ATTENDANCE_POINTS[attendanceStatus],
	);
	return legacyPoint ? [legacyPoint] : [];
}

export const hasSentPointEmail = (points: readonly Doc<"points">[]) =>
	points.some((point) => point._creationTime + DAY_MS <= Date.now());
