import { ORGANIZER_ROLE_LABELS } from "@workspace/shared/constants";
import { DELIVERY_LABELS } from "@workspace/shared/events/planning";
import { DAY_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { findEventPlanning, queryUnresolvedEmails } from "../events/planning/helpers";
import { getOrganizers } from "../events/queries";
import {
	findReviewedReminder,
	hasDeliveredReviewedReminder,
	loadReminderInfo,
} from "../events/reminders/queries";
import { findLatestCampaign } from "../feedback/delivery/campaigns";
import { findCampaignReport } from "../feedback/reports/helpers";
import { internalQuery, type QueryCtx } from "../functions";
import { formatHtml } from "./actions/targets";
import { RECENT_DAYS, searchEvents } from "./eventSearch";

const MAX_EVENTS = 3;
const MAX_EMAILS = 20;

const PLANNING_LABELS = {
	preparing: "ikke sendt til bedriften",
	invited: "sendt til bedriften",
	manual: "fulgt opp utenom Bifrost",
	closed: "avsluttet",
};
const ANSWER_LABELS = {
	awaiting_email: "bedriften har ikke bekreftet svarene på e-post",
	ready: "venter på godkjenning",
	approved: "godkjent",
	superseded: "erstattet av nyere svar",
};
const REPORT_LABELS = {
	building: "lages",
	draft: "ikke sendt til bedriften",
	approved: "sendt til bedriften",
	revoked: "delingen er stoppet",
};
const REPORT_DELIVERY_LABELS = {
	pending: "klargjøres",
	queued: "i sendekø",
	delivered: "levert",
	failed: "sending feilet",
};

async function describePlanning(ctx: QueryCtx, event: Doc<"events">) {
	const planning = await findEventPlanning(ctx, event._id);
	if (!planning) return undefined;
	const submission = planning.latestSubmissionId && (await ctx.db.get(planning.latestSubmissionId));
	const failedEmails = await queryUnresolvedEmails(ctx, planning._id).take(MAX_EMAILS);
	return {
		status: PLANNING_LABELS[planning.status],
		...pick(planning, ["contactName", "contactEmail", "sentAt", "manualNote", "error"]),
		companyAnswers: submission
			? {
					status: ANSWER_LABELS[submission.status],
					...submission.draft,
					requestedProductId: undefined,
					requestedProduct:
						submission.draft.requestedProductId &&
						(await ctx.db.get(submission.draft.requestedProductId))?.name,
					description: formatHtml(submission.draft.description),
				}
			: undefined,
		failedEmails:
			failedEmails.length > 0
				? failedEmails.map(({ envelope, status, error }) => ({
						to: envelope.to,
						status: DELIVERY_LABELS[status],
						error,
					}))
				: undefined,
	};
}

async function describeReminder(ctx: QueryCtx, { _id, externalEvent }: Doc<"events">) {
	if (externalEvent) return undefined;
	const approved = await findReviewedReminder(ctx, _id);
	return {
		extraText: await loadReminderInfo(ctx, _id),
		approvedAt: approved?.queuedAt,
		isDelivered: approved ? await hasDeliveredReviewedReminder(ctx, _id) : false,
	};
}

async function describeReport(ctx: QueryCtx, { _id }: Doc<"events">) {
	const campaign = await findLatestCampaign(ctx, _id);
	const report = campaign && (await findCampaignReport(ctx, campaign._id));
	if (!report) return undefined;
	return {
		status: REPORT_LABELS[report.status],
		delivery:
			report.status === "approved" && report.deliveryStatus
				? REPORT_DELIVERY_LABELS[report.deliveryStatus]
				: undefined,
		...pick(report, ["recipientEmail", "totalResponses", "approvedAt"]),
	};
}

async function describeEvent(ctx: QueryCtx, event: Doc<"events">) {
	const [company, foodItem, organizers] = await Promise.all([
		ctx.db.get(event.hostingCompany),
		event.foodItem ? ctx.db.get(event.foodItem) : null,
		getOrganizers(ctx, event._id),
	]);
	return {
		eventId: event._id,
		title: event.title,
		details: {
			company: company?.name,
			...pick(event, [
				"eventStart",
				"registrationOpens",
				"published",
				"location",
				"participationLimit",
				"language",
				"ageRestriction",
				"externalUrl",
				"teaser",
			]),
			product: event.product?.name,
			food: foodItem?.name,
			description: formatHtml(event.description),
			organizers: organizers.map(({ name, role }) => ({ name, role: ORGANIZER_ROLE_LABELS[role] })),
			reminder: await describeReminder(ctx, event),
			companyPlanning: event.externalEvent ? undefined : await describePlanning(ctx, event),
			feedbackReport: await describeReport(ctx, event),
		},
	};
}

export const search = internalQuery({
	args: { event: v.string(), eventDate: v.optional(v.string()) },
	handler: async (ctx, target) => {
		await requireRole(ctx, internalRoles);
		const matches = await searchEvents(ctx, target, Date.now() - RECENT_DAYS * DAY_MS);
		return {
			total: matches.length,
			events: await Promise.all(
				matches.slice(0, MAX_EVENTS).map((event) => describeEvent(ctx, event)),
			),
		};
	},
});
