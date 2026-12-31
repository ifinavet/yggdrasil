import { calculateHighlightTotals } from "@workspace/shared/feedback/report";
import { sum } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { MIN_GROUP_FOR_ANONYMITY } from "../assistant/anonymity";
import { internalRoles, requireRole } from "../auth/accessRights";
import { findPreviousReport } from "../companies/history";
import { isFullyRecorded, loadEventNumbers } from "../engagement/stats";
import { findLatestCampaign } from "../feedback/delivery/campaigns";
import { findCampaignReport } from "../feedback/reports/helpers";
import { type QueryCtx, query } from "../functions";

const RATE_EVENTS = 20;
const MIN_RATE_EVENTS = 3;
const RATE_SCAN = 60;

const findNumbers = (ctx: QueryCtx, event: Doc<"events">) =>
	loadEventNumbers(ctx, event, Number.POSITIVE_INFINITY);

async function calculateShowUpRate(ctx: QueryCtx, before: number) {
	const recent = await ctx.db
		.query("eventStats")
		.withIndex("by_eventStart", (q) => q.lt("eventStart", before))
		.order("desc")
		.take(RATE_SCAN);
	const recorded = recent.filter(isFullyRecorded).slice(0, RATE_EVENTS);
	if (recorded.length < MIN_RATE_EVENTS) return null;
	return (
		sum(recorded.map(({ showedUp }) => showedUp)) /
		sum(recorded.map(({ registered }) => registered))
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
		hasWrittenAnswers:
			report.status === "approved" && report.totalResponses >= MIN_GROUP_FOR_ANONYMITY,
	};
}

async function loadReport(ctx: QueryCtx, eventId: Id<"events">) {
	const campaign = await findLatestCampaign(ctx, eventId);
	const report = campaign && (await findCampaignReport(ctx, campaign._id));
	return report ? summarizeReport(report) : null;
}

async function loadPreviousEvent(ctx: QueryCtx, event: Doc<"events">) {
	const previous = await findPreviousReport(ctx, event);
	if (!previous) return null;
	const numbers = await findNumbers(ctx, previous.event);
	const { status: _status, ...answers } = summarizeReport(previous.report);
	const { _id, title, eventStart } = previous.event;
	return {
		eventId: _id,
		title,
		eventStart,
		...answers,
		registered: numbers.registered,
		attended: numbers.attendanceRecorded ? numbers.showedUp : null,
	};
}

export const get = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		await requireRole(ctx, internalRoles);
		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Arrangementet finnes ikke.");
		const [numbers, showUpRate, report, previous] = await Promise.all([
			findNumbers(ctx, event),
			calculateShowUpRate(ctx, event.eventStart),
			loadReport(ctx, eventId),
			loadPreviousEvent(ctx, event),
		]);
		return {
			registered: numbers.registered,
			limit: event.participationLimit,
			attended: numbers.attendanceRecorded ? numbers.showedUp : null,
			missingAttendance: numbers.registered - numbers.showedUp - numbers.noShows,
			showUpRate,
			report,
			previous,
		};
	},
});
