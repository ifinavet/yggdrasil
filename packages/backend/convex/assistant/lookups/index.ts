import { boardMeetings } from "./boardMeetings";
import type { Lookup } from "./define";
import { emails } from "./emails";
import { eventFigures } from "./eventFigures";
import { eventDetails, eventFeedback, events, eventTasks } from "./events";
import { eventTraffic } from "./eventTraffic";
import { companies, forecast, statistics, studyPrograms } from "./insight";
import { invoices } from "./invoices";
import { jobListings } from "./jobListings";
import { members, organization, products } from "./navet";
import { pages } from "./pages";
import { reminders } from "./reminders";
import { semesterPlan } from "./semesterPlan";

export const LOOKUPS: Readonly<Record<string, Lookup>> = {
	get_organization: organization,
	get_members: members,
	get_products: products,
	get_events: events,
	get_event_details: eventDetails,
	get_event_figures: eventFigures,
	get_event_tasks: eventTasks,
	get_event_traffic: eventTraffic,
	get_statistics: statistics,
	get_forecast: forecast,
	get_study_programs: studyPrograms,
	get_companies: companies,
	get_event_feedback: eventFeedback,
	get_job_listings: jobListings,
	get_semester_plan: semesterPlan,
	get_pages: pages,
	get_invoices: invoices,
	get_board_meetings: boardMeetings,
	get_emails: emails,
	get_reminders: reminders,
};
