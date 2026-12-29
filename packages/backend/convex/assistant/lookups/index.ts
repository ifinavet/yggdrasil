import type { Lookup } from "./define";
import { eventFeedback, events, semesterPlan } from "./events";
import { companies, statistics } from "./insight";
import { jobListings, organization, products } from "./navet";

export const LOOKUPS: Readonly<Record<string, Lookup>> = {
	get_organization: organization,
	get_products: products,
	get_events: events,
	get_statistics: statistics,
	get_companies: companies,
	get_event_feedback: eventFeedback,
	get_job_listings: jobListings,
	get_semester_plan: semesterPlan,
};
