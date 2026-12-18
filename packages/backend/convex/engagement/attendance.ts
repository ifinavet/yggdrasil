import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

type AttendanceStatus = NonNullable<Doc<"registrations">["attendanceStatus"]>;

export async function markAttendance(
	ctx: MutationCtx,
	registration: Pick<Doc<"registrations">, "_id" | "eventId" | "userId" | "attendanceStatus">,
	status: AttendanceStatus,
	markedBy: Id<"users"> | undefined,
	at = Date.now(),
) {
	await ctx.db.patch(registration._id, { attendanceStatus: status, attendanceTime: at });
	if (registration.attendanceStatus === status) return;
	await ctx.db.insert("attendanceLog", {
		eventId: registration.eventId,
		registrationId: registration._id,
		userId: registration.userId,
		fromStatus: registration.attendanceStatus,
		toStatus: status,
		markedBy,
		at,
	});
}
