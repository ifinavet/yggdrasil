import { addOsloDays, convertOsloDateTime } from "./semester";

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

export function getEventPlanningTime(eventStart: number, leadDays: number): number {
	return convertOsloDateTime(addOsloDays(eventStart, -leadDays), "09:00");
}
