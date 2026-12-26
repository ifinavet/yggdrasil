import { osloDateTimeToEpoch, osloDayAfter } from "./semester";

export const EVENT_PLANNING = {
	channelDaysBefore: 35,
	companyContactDaysBefore: 28,
	archiveDaysAfter: 7,
	practicalDaysBefore: 2,
	expensesDaysAfter: 1,
	promotionDaysBefore: 1,
	textDaysBefore: 14,
	checklistDaysBefore: 7,
	approvalDaysAfter: 3,
	unsentReportAlertDaysAfter: 6,
	reminderReviewDaysBefore: 4,
	reminderNagDaysBefore: 3,
};

export function eventPlanningAt(eventStart: number, daysBefore: number): number {
	return osloDateTimeToEpoch(osloDayAfter(eventStart, -daysBefore), "09:00");
}
