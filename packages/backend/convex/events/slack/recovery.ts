import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import {
	DAY_MS,
	EVENT_PLANNING,
	getEventPlanningTime,
	REMINDER_DAYS,
} from "@workspace/shared/time";
import type { Doc } from "../../_generated/dataModel";
import { findLatestCampaign } from "../../feedback/delivery/campaigns";
import { findCampaignReport } from "../../feedback/reports/helpers";
import type { MutationCtx } from "../../functions";
import { enqueueSystemMessage } from "../../iam/notifications";
import { countRegistrationsWithStatus } from "../helper";
import type { getOrganizers } from "../queries";
import { REMINDER_KINDS } from "../reminders/schedule";
import {
	formatFeedbackSentText,
	formatReminderSentText,
	formatReportReadyMessage,
	formatReportReadyText,
	formatUnregisterWaveText,
	formatUnsentReportText,
	registrationFullText,
	reportSentText,
} from "./messages";

type Notice = { key: string; text: string };
type Organizer = Awaited<ReturnType<typeof getOrganizers>>[number];

async function listUpcomingNotices(ctx: MutationCtx, event: Doc<"events">, now: number) {
	const notices: Notice[] = [];
	if (!event.published || event.eventStart <= now) return notices;
	if (
		event.participationLimit > 0 &&
		(await countRegistrationsWithStatus(ctx, event._id, "registered")) >= event.participationLimit
	)
		notices.push({ key: "registration-full", text: registrationFullText });
	if (event.registrationOpens <= now)
		notices.push({
			key: `registration-open:${event.registrationOpens}`,
			text: "Påmeldingen er åpen! 🎉",
		});
	if (event.remindersEnabled) {
		const reminders = await Promise.all(
			REMINDER_KINDS.map(async (kind) => {
				const sent = await ctx.db
					.query("eventReminderDeliveries")
					.withIndex("by_eventId_and_kind_and_userId", (q) =>
						q.eq("eventId", event._id).eq("kind", kind),
					)
					.filter((q) =>
						q.and(q.eq(q.field("sent"), true), q.eq(q.field("eventStart"), event.eventStart)),
					)
					.first();
				return sent ? [{ key: `reminder-sent:${kind}`, text: formatReminderSentText(kind) }] : [];
			}),
		);
		notices.push(...reminders.flat());
	}
	const wave = await ctx.db
		.query("engagementAlerts")
		.withIndex("by_eventId_and_rule", (q) =>
			q.eq("eventId", event._id).eq("rule", "unregisterWave"),
		)
		.order("desc")
		.first();
	if (wave && !wave.dismissedAt && wave.triggeredAt >= now - DAY_MS)
		notices.push({
			key: `unregister-wave:${wave.triggeredAt}`,
			text: formatUnregisterWaveText(wave.summary, wave.detail),
		});
	return notices;
}

async function listFeedbackNotices(
	ctx: MutationCtx,
	event: Doc<"events">,
	organizers: Organizer[],
	now: number,
) {
	if (!event.feedbackEnabled) return [];
	const campaign = await findLatestCampaign(ctx, event._id);
	if (!campaign || campaign.status === "cancelled") return [];
	const rounds = await Promise.all(
		[0, ...REMINDER_DAYS].map(async (round) => {
			const sent = await ctx.db
				.query("feedbackDeliveries")
				.withIndex("by_campaignId", (q) => q.eq("campaignId", campaign._id))
				.filter((q) =>
					q.and(
						q.eq(q.field("round"), round),
						q.neq(q.field("outcome"), "failed"),
						q.or(q.neq(q.field("sentAt"), undefined), q.eq(q.field("outcome"), "delivered")),
					),
				)
				.first();
			return sent
				? [{ key: `feedback-sent:${campaign._id}:${round}`, text: formatFeedbackSentText(round) }]
				: [];
		}),
	);
	const notices: Notice[] = rounds.flat();
	const report = await findCampaignReport(ctx, campaign._id);
	if (report?.status === "draft") {
		notices.push({
			key: `report-ready:${report._id}`,
			text: formatReportReadyText(report.totalResponses),
		});
		if (report.totalResponses > 0)
			await enqueueSystemMessage(ctx, {
				channel: SYSTEM_ALERTS_CHANNEL,
				clientMsgId: `feedback-report-${report._id}`,
				since: report.readyAt ?? report._creationTime,
				text: formatReportReadyMessage(event),
			});
		const unsentAlertAt = getEventPlanningTime(
			report.readyAt ?? report._creationTime,
			-EVENT_PLANNING.unsentReportAlertDaysAfter,
		);
		if (report.totalResponses > 0 && unsentAlertAt <= now) {
			await enqueueSystemMessage(ctx, {
				channel: SYSTEM_ALERTS_CHANNEL,
				clientMsgId: `report-unsent-${report._id}`,
				since: unsentAlertAt,
				text: formatUnsentReportText(
					event,
					report,
					organizers.filter(({ role }) => role === "hovedansvarlig"),
				),
			});
		}
	}
	if (
		report?.status === "approved" &&
		report.followupFinishedAt !== undefined &&
		report.deliveryStatus !== "failed"
	)
		notices.push({
			key: `report-sent:${report._id}:${report.deliveryAttempt ?? 0}`,
			text: reportSentText,
		});
	return notices;
}

export async function listRecoverableNotices(
	ctx: MutationCtx,
	event: Doc<"events">,
	organizers: Organizer[],
	now: number,
) {
	return [
		...(await listUpcomingNotices(ctx, event, now)),
		...(await listFeedbackNotices(ctx, event, organizers, now)),
	];
}
