import { getHuginUrl } from "../constants/hugin-url";
import { IFI_ADDRESS } from "../constants/urls";
import { buildGoogleCalendarUrl } from "../time";

export { IFI_ADDRESS, IFI_MAP_URL } from "../constants/urls";
export function formatInterviewDetails() {
	return `Se eller avlys intervjuet i Hugin: ${getHuginUrl()}/admissions`;
}
export function buildInterviewCalendarUrl(interview: {
	startAt: number;
	endAt: number;
	room: string;
}) {
	return buildGoogleCalendarUrl({
		title: "Opptaksintervju med Navet",
		location: `Rom ${interview.room}, IFI, ${IFI_ADDRESS}`,
		eventStart: interview.startAt,
		eventEnd: interview.endAt,
		url: formatInterviewDetails(),
	});
}
