import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
	"Prepare company planning invitations",
	{ hours: 1 },
	internal.events.planning.lifecycle.discover,
	{},
);
crons.interval(
	"Recover company planning email delivery",
	{ minutes: 5 },
	internal.events.planning.delivery.recover,
	{},
);

crons.interval("Recover logged email delivery", { minutes: 5 }, internal.mail.log.recover, {});

crons.interval(
	"Check and update pending registrations",
	{ hours: 2 },
	internal.events.waitlist.mutations.checkPendingRegistrations,
	{},
);

crons.interval(
	"Check if any points should be deleted",
	{ hours: 2 },
	internal.points.mutations.removeExpiredPoints,
);

crons.interval(
	"Detect engagement alerts",
	{ minutes: 10 },
	internal.engagement.alerts.detectAlerts,
);

crons.interval(
	"Backfill and verify event stats",
	{ minutes: 5 },
	internal.engagement.statsSweep.sweepStats,
	{},
);

crons.interval(
	"Backfill pace curves of past events",
	{ minutes: 5 },
	internal.engagement.curves.backfillCurves,
	{},
);

crons.interval(
	"Repair stats of events near their start",
	{ minutes: 10 },
	internal.engagement.statsSweep.repairRecentStats,
	{},
);

crons.interval(
	"Catch up missed registration opening alerts",
	{ minutes: 5 },
	internal.events.mutations.catchUpRegistrationOpenAlerts,
	{},
);

crons.interval(
	"Alert about events without a reminder email",
	{ hours: 1 },
	internal.events.reminders.mutations.alertMissingReminders,
);
crons.cron(
	"Free for all on today's event",
	"0 12 * * 2,4",
	internal.events.waitlist.mutations.clearUnseatedRegistrations,
);

crons.cron(
	"Update the year of each student",
	"0 0 1 8 *",
	internal.users.students.mutations.updateYear,
);

crons.cron(
	"Roll over semesters",
	"0 3 * * *",
	internal.semesterPlanning.semesters.mutations.rolloverSemesters,
	{},
);

crons.cron(
	"Snapshot students for open semesters",
	"15 3 * * *",
	internal.semesterPlanning.semesters.studentSnapshots.startSnapshots,
	{},
);

crons.cron(
	"Vacate board positions whose term has ended",
	"0 4 * * *",
	internal.users.organization.mutations.vacateEndedTerms,
	{},
);

crons.cron(
	"Erase former members after the retention period",
	"45 3 * * *",
	internal.users.organization.former.purgeExpiredMembers,
	{},
);

crons.cron("Reconcile workspace accounts", "30 3 * * *", internal.iam.actions.reconcile, {});

crons.interval(
	"Create company Slack channels, reconcile access, send event updates and archive finished work",
	{ minutes: 5 },
	internal.events.slack.lifecycle.reconcile,
	{},
);

crons.interval(
	"Retry pending system Slack messages",
	{ minutes: 5 },
	internal.iam.notifications.retryPending,
	{},
);

crons.interval(
	"Recover admissions email delivery",
	{ minutes: 5 },
	internal.admissions.delivery.tracking.recover,
	{},
);

crons.interval(
	"Check admissions deadlines",
	{ minutes: 5 },
	internal.admissions.internal.notifyDeadline,
	{},
);

crons.interval(
	"Send board meeting notices",
	{ minutes: 15 },
	internal.boardMeetings.notices.startDueNotices,
	{},
);

crons.cron(
	"Read new and changed documents for the assistant",
	"30 2 * * *",
	internal.assistant.sync.start,
	{},
);

crons.cron(
	"Write search words for new and changed documents",
	"0 3 * * *",
	internal.assistant.searchWords.fill,
	{},
);

crons.cron(
	"Erase old conversations with the assistant",
	"15 4 * * *",
	internal.assistant.conversations.eraseExpired,
	{},
);

crons.cron(
	"Send deadline notices from the assistant",
	"0 6 * * *",
	internal.assistant.reminders.startDeadlineNotices,
	{},
);

export default crons;
