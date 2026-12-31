import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { DATE_PATTERNS, DAY_MS, formatOsloDate, MINUTE_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { getOrganizers, loadCompanyWithLogo } from "../events/queries";
import {
	formatAlertSentence,
	formatOrganizerNames,
	formatUnregisterWaveText,
} from "../events/slack/messages";
import { queueEventNotification } from "../events/slack/state";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import { getBifrostOrigin } from "../lib/origins";
import type { AlertRule } from "./schema";
import { listUpcomingEvents, loadLiveState } from "./snapshot";

const WATCHED_EVENT_LIMIT = 50;
const DEDUP_WINDOW_MS = DAY_MS;

type Snapshot = Awaited<ReturnType<typeof loadLiveState>>;

const RULE_BY_STATUS: Partial<Record<Snapshot["status"]["kind"], AlertRule>> = {
	wave: "unregisterWave",
	noRegistrations: "noRegistrations",
};

export function describeAlert(
	rule: AlertRule,
	event: Doc<"events">,
	companyName: string,
	snapshot: Snapshot,
): { summary: string; detail?: string } {
	const name = `${event.title}, ${companyName}`;
	if (rule === "unregisterWave") {
		const times = snapshot.unregistrations.map((entry) => entry.at);
		const minutes = Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / MINUTE_MS));
		return {
			summary: `${times.length} avmeldinger på ${minutes} min på ${name}`,
		};
	}
	return {
		summary: `Ingen påmeldinger på ${name}`,
		detail: `Påmeldingen åpnet ${formatOsloDate(event.registrationOpens, DATE_PATTERNS.shortDate)}`,
	};
}

const SLACK_INTRO: Record<AlertRule, { title: string; hint: string; hasMention: boolean }> = {
	unregisterWave: {
		title: "🏃💨 Mange meldte seg av på kort tid",
		hint: "Det kan bety at noe har endret seg, for eksempel tidspunkt, sted eller at noe annet kolliderer.",
		hasMention: false,
	},
	noRegistrations: {
		title: "🦗 Ingen har meldt seg på ennå",
		hint: "Sjekk at arrangementet er publisert og har blitt delt i kanalene våre.",
		hasMention: true,
	},
};

type Organizer = { name: string; slackUserId?: string };

export function formatSlackText(
	rule: AlertRule,
	eventId: Doc<"events">["_id"],
	alert: { summary: string; detail?: string },
	organizers: Organizer[],
	origin: string,
) {
	const { title, hint, hasMention } = SLACK_INTRO[rule];
	return [
		title,
		formatAlertSentence(alert.summary, alert.detail),
		...(organizers.length > 0
			? [`🙋 Hovedansvarlig: ${formatOrganizerNames(organizers, hasMention).join(", ")}`]
			: []),
		`💡 ${hint}`,
		`👉 <${origin}/events/${eventId}|Åpne arrangementet> · <${origin}/insight|Se innsikt>`,
	].join("\n");
}

async function findLeadOrganizers(ctx: MutationCtx, eventId: Doc<"events">["_id"]) {
	return (await getOrganizers(ctx, eventId)).filter(({ role }) => role === "hovedansvarlig");
}

async function hasRecentAlert(
	ctx: MutationCtx,
	event: Doc<"events">,
	rule: AlertRule,
	now: number,
) {
	const latest = await ctx.db
		.query("engagementAlerts")
		.withIndex("by_eventId_and_rule", (q) => q.eq("eventId", event._id).eq("rule", rule))
		.order("desc")
		.first();
	return latest !== null && latest.triggeredAt > now - DEDUP_WINDOW_MS;
}

export const detectAlerts = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const origin = getBifrostOrigin();
		const candidates = await Promise.all(
			(await listUpcomingEvents(ctx, now, WATCHED_EVENT_LIMIT)).map(async (event) => {
				const snapshot = await loadLiveState(ctx, event, now);
				const rule = RULE_BY_STATUS[snapshot.status.kind];
				if (!rule || (await hasRecentAlert(ctx, event, rule, now))) return null;
				const { name } = await loadCompanyWithLogo(ctx, event.hostingCompany);
				return { event, rule, ...describeAlert(rule, event, name, snapshot) };
			}),
		);
		const triggered = candidates.filter((candidate) => candidate !== null);
		await Promise.all(
			triggered.map(async ({ event, rule, summary, detail }) => {
				const [organizers] = await Promise.all([
					findLeadOrganizers(ctx, event._id),
					ctx.db.insert("engagementAlerts", {
						eventId: event._id,
						rule,
						summary,
						detail,
						triggeredAt: now,
					}),
				]);
				if (rule === "unregisterWave")
					await queueEventNotification(
						ctx,
						event._id,
						`unregister-wave:${now}`,
						formatUnregisterWaveText(summary, detail),
					);
				await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, {
					channel: SYSTEM_ALERTS_CHANNEL,
					clientMsgId: `engagement-${event._id}-${rule}-${now}`,
					text: formatSlackText(rule, event._id, { summary, detail }, organizers, origin),
				});
			}),
		);
		return triggered.length;
	},
});

export const dismissAlert = mutation({
	args: { alertId: v.id("engagementAlerts") },
	handler: async (ctx, { alertId }) => {
		await requireRole(ctx, internalRoles);
		await ctx.db.patch(alertId, { dismissedAt: Date.now() });
	},
});
