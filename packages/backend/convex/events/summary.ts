import { calculateHighlightTotals } from "@workspace/shared/feedback/report";
import { sum } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { MIN_GROUP_FOR_ANONYMITY } from "../assistant/anonymity";
import { internalRoles, requireRole } from "../auth/accessRights";
import { findPreviousReport } from "../companies/history";
import { isFullyRecorded, loadEventStats } from "../engagement/stats";
import { findEventReport } from "../feedback/reports/helpers";
import { type QueryCtx, query } from "../functions";

const SHOW_UP_EVENTS = 20;
const MIN_SHOW_UP_EVENTS = 3;
const SHOW_UP_SCAN = 60;

const loadLatestStats = (ctx: QueryCtx, event: Doc<"events">) =>
	loadEventStats(ctx, event, Number.POSITIVE_INFINITY);

async function calculateShowUpRate(ctx: QueryCtx, until: number) {
	const recent = await ctx.db
		.query("eventStats")
		.withIndex("by_eventStart", (q) => q.lt("eventStart", until))
		.order("desc")
		.take(SHOW_UP_SCAN);
	const fullyRecordedEvents = recent.filter(isFullyRecorded).slice(0, SHOW_UP_EVENTS);
	if (fullyRecordedEvents.length < MIN_SHOW_UP_EVENTS) return null;
	return (
		sum(fullyRecordedEvents.map(({ showedUp }) => showedUp)) /
		sum(fullyRecordedEvents.map(({ registered }) => registered))
	);
}

function summarizeReport(report: Doc<"feedbackReports">) {
	const { ratingSum, ratings, workInterest, employmentAnswers } = calculateHighlightTotals(
		report.questions,
	);
	return {
		status: report.status,
		responses: report.totalResponses,
		rating: ratings > 0 ? ratingSum / ratings : null,
		workInterest,
		employmentAnswers,
		hasTextAnswers:
			report.status === "approved" && report.totalResponses >= MIN_GROUP_FOR_ANONYMITY,
	};
}

async function loadReport(ctx: QueryCtx, eventId: Id<"events">) {
	const report = await findEventReport(ctx, eventId);
	return report ? summarizeReport(report) : null;
}

async function loadPreviousEvent(ctx: QueryCtx, event: Doc<"events">) {
	const previous = await findPreviousReport(ctx, event);
	if (!previous) return null;
	const stats = await loadLatestStats(ctx, previous.event);
	const { status: _status, ...answers } = summarizeReport(previous.report);
	const { _id, title, eventStart } = previous.event;
	return {
		eventId: _id,
		title,
		eventStart,
		...answers,
		registered: stats.registered,
		attended: stats.attendanceRecorded ? stats.showedUp : null,
	};
}

export const get = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Arrangementet finnes ikke.");
		const [stats, showUpRate, report, previous] = await Promise.all([
			loadLatestStats(ctx, event),
			calculateShowUpRate(ctx, event.eventStart),
			loadReport(ctx, eventId),
			loadPreviousEvent(ctx, event),
		]);
		return {
			registered: stats.registered,
			limit: event.participationLimit,
			attended: stats.attendanceRecorded ? stats.showedUp : null,
			missingAttendance: stats.registered - stats.showedUp - stats.noShows,
			showUpRate,
			report,
			previous,
		};
	},
});
