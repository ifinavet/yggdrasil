import { boardMeetings } from "./boardMeetings";
import type { Lookup } from "./define";
import { emails } from "./emails";
import { eventFigures } from "./eventFigures";
import { eventFeedback, events, eventTasks } from "./events";
import { eventTraffic } from "./eventTraffic";
import { companies, statistics, studyPrograms } from "./insight";
import { jobListings, members, organization, products } from "./navet";
import { semesterPlan } from "./semesterPlan";

export const LOOKUPS: Readonly<Record<string, Lookup>> = {
	get_organization: organization,
	get_members: members,
	get_products: products,
	get_events: events,
	get_event_figures: eventFigures,
	get_event_tasks: eventTasks,
	get_event_traffic: eventTraffic,
	get_statistics: statistics,
	get_study_programs: studyPrograms,
	get_companies: companies,
	get_event_feedback: eventFeedback,
	get_job_listings: jobListings,
	get_semester_plan: semesterPlan,
	get_board_meetings: boardMeetings,
	get_emails: emails,
};
