import { defineSchema } from "convex/server";
import { admissionsSchema } from "./admissions/schema";
import { assistantSchema } from "./assistant/schema";
import { accessSchema } from "./auth/schema";
import { boardMeetingsSchema } from "./boardMeetings/schema";
import { companiesSchema } from "./companies/schema";
import { deletionsSchema } from "./deletions/schema";
import { engagementSchema } from "./engagement/schema";
import { planningSchema } from "./events/planning/schema";
import { eventsSchema } from "./events/schema";
import { eventSlackSchema } from "./events/slack/schema";
import { feedbackReportSchema } from "./feedback/reports/schema";
import { feedbackSchema } from "./feedback/schema";
import { iamSchema } from "./iam/schema";
import { invoicingSchema } from "./invoicing/schema";
import { jobListingOrdersSchema } from "./jobListingOrders/schema";
import { jobListingsSchema } from "./jobListings/schema";
import { mailSchema } from "./mail/schema";
import { pagesSchema } from "./pages/schema";
import { pointsSchema } from "./points/schema";
import { productsSchema } from "./products/schema";
import { semesterPlanningSchema } from "./semesterPlanning/schema";
import { usersSchema } from "./users/clerk/schema";
import { guidesSchema } from "./users/guides/schema";
import { organizationSchema } from "./users/organization/schema";
import { studentsSchema } from "./users/students/schema";

export default defineSchema({
	...companiesSchema,
	...eventsSchema,
	...planningSchema,
	...eventSlackSchema,
	...engagementSchema,
	...jobListingsSchema,
	...jobListingOrdersSchema,
	...mailSchema,
	...pagesSchema,
	...usersSchema,
	...organizationSchema,
	...studentsSchema,
	...guidesSchema,
	...pointsSchema,
	...feedbackSchema,
	...feedbackReportSchema,
	...accessSchema,
	...deletionsSchema,
	...semesterPlanningSchema,
	...productsSchema,
	...invoicingSchema,
	...iamSchema,
	...admissionsSchema,
	...boardMeetingsSchema,
	...assistantSchema,
});
