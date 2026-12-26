import type { Doc } from "../../_generated/dataModel";

export function showedUp(attendanceStatus: Doc<"registrations">["attendanceStatus"]) {
	return attendanceStatus === "confirmed" || attendanceStatus === "late";
}
