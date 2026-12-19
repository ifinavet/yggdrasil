import { huginUrl } from "../constants/hugin-url";
import { IFI_ADDRESS } from "../constants/urls";
import { googleCalendarUrl } from "../time";

export { IFI_ADDRESS, IFI_MAP_URL } from "../constants/urls";
export function interviewDetails() {
	return `Se eller avlys intervjuet i Hugin: ${huginUrl()}/admissions`;
}
export function interviewCalendarUrl(interview: { startAt: number; endAt: number; room: string }) {
	return googleCalendarUrl({
		title: "Opptaksintervju med Navet",
		location: `Rom ${interview.room}, IFI, ${IFI_ADDRESS}`,
		eventStart: interview.startAt,
		eventEnd: interview.endAt,
		url: interviewDetails(),
	});
}
