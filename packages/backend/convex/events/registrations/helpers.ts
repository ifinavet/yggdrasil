import type { Doc } from "../../_generated/dataModel";

export function hasShownUp(attendanceStatus: Doc<"registrations">["attendanceStatus"]) {
	return attendanceStatus === "confirmed" || attendanceStatus === "late";
}
