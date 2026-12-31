import { MINUTE_MS } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { findDueBoardReminder } from "../admissions/rules";
import { isObsoleteNotice } from "../boardMeetings/notices";
import { isStalePlanningNotice } from "../events/planning/lifecycle";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../functions";
import { calculateSlackRetryDelayMs } from "../lib/slackRetry";
import { readSlackConfig } from "./config";
import { createSlackClient } from "./slack";

const messageArgs = {
	channel: v.string(),
	text: v.string(),
	clientMsgId: v.string(),
	since: v.optional(v.number()),
};

type MessageArgs = { channel: string; text: string; clientMsgId: string; since?: number };

export async function enqueueSystemMessage(ctx: MutationCtx, args: MessageArgs, schedule = true) {
	const existing = await ctx.db
		.query("slackSystemDeliveries")
		.withIndex("by_channel_and_clientMsgId", (q) =>
			q.eq("channel", args.channel).eq("clientMsgId", args.clientMsgId),
		)
		.unique();
	if (existing?.status === "sent") return null;
	if (existing?.status === "cancelled") {
		if (await isObsoleteDelivery(ctx, existing)) return null;
		await ctx.db.patch(existing._id, {
			status: "pending",
			nextAttemptAt: Date.now(),
			text: args.text,
		});
	}
	const id =
		existing?._id ??
		(await ctx.db.insert("slackSystemDeliveries", {
			...args,
			since: args.since ?? Date.now(),
			status: "pending",
			nextAttemptAt: Date.now(),
			attempts: 0,
		}));
	if (schedule && (!existing || existing.status === "cancelled"))
		await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, args);
	return id;
}

export const enqueue = internalMutation({
	args: messageArgs,
	handler: async (ctx, args): Promise<Id<"slackSystemDeliveries"> | null> =>
		enqueueSystemMessage(ctx, args, false),
});

function parseOpeningNotice(clientMsgId: string) {
	const [, eventId, registrationOpens] =
		/^registration-open-([^-]+)-(\d+)$/.exec(clientMsgId) ?? [];
	if (!eventId) return null;
	return { eventId: eventId as Id<"events">, registrationOpens: Number(registrationOpens) };
}

async function isObsoleteDelivery(ctx: MutationCtx, item: Doc<"slackSystemDeliveries">) {
	const admission = /^admissions:(deadline|retention|incomplete):(.+)$/.exec(item.clientMsgId);
	if (admission) {
		const id = ctx.db.normalizeId("admissionPeriods", admission[2] ?? "");
		const period = id && (await ctx.db.get(id));
		if (!period) return true;
		if (admission[1] !== "incomplete")
			return findDueBoardReminder(period, Date.now()) !== admission[1];
		return period.closeSummary?.ready === period.closeSummary?.accepted;
	}
	if (item.clientMsgId.startsWith("planning:")) {
		const [, rawId, ...key] = item.clientMsgId.split(":");
		const id = ctx.db.normalizeId("events", rawId ?? "");
		return !id || (await isStalePlanningNotice(ctx, id, `planning:${key.join(":")}`));
	}
	const boardMeeting = /^board-meeting:([^:]+):(\d+)$/.exec(item.clientMsgId);
	if (boardMeeting) {
		const meetingId = ctx.db.normalizeId("boardMeetings", boardMeeting[1] ?? "");
		return isObsoleteNotice(ctx, meetingId, Number(boardMeeting[2]));
	}
	const opening = parseOpeningNotice(item.clientMsgId);
	if (opening) {
		const event = await ctx.db.get(opening.eventId);
		return (
			!event?.published ||
			event.externalEvent ||
			event.eventStart <= Date.now() ||
			event.registrationOpens !== opening.registrationOpens
		);
	}
	const reportAlert = /^(?:feedback-report|report-unsent)-(.+)$/.exec(item.clientMsgId);
	if (reportAlert) {
		const report = await ctx.db.get(reportAlert[1] as Id<"feedbackReports">);
		return report?.status !== "draft" || report.totalResponses === 0;
	}
	return false;
}

export const claim = internalMutation({
	args: { id: v.id("slackSystemDeliveries"), token: v.string() },
	handler: async (ctx, { id, token }) => {
		const item = await ctx.db.get(id);
		if (
			item?.status !== "pending" ||
			item.nextAttemptAt > Date.now() ||
			(item.leaseUntil ?? 0) > Date.now()
		)
			return null;
		if (await isObsoleteDelivery(ctx, item)) {
			await ctx.db.patch(id, { status: "cancelled" });
			return null;
		}
		await ctx.db.patch(id, {
			leaseToken: token,
			leaseUntil: Date.now() + 5 * MINUTE_MS,
			attempts: item.attempts + 1,
		});
		return item;
	},
});

export const complete = internalMutation({
	args: { id: v.id("slackSystemDeliveries"), token: v.string(), error: v.optional(v.string()) },
	handler: async (ctx, { id, token, error }) => {
		const item = await ctx.db.get(id);
		if (!item || item.leaseToken !== token) throw new Error("Slack delivery lease expired");
		if (error === undefined) {
			const opening = parseOpeningNotice(item.clientMsgId);
			if (opening) {
				const notice = await ctx.db
					.query("eventRegistrationOpenNotices")
					.withIndex("by_eventId_and_registrationOpens", (q) =>
						q.eq("eventId", opening.eventId).eq("registrationOpens", opening.registrationOpens),
					)
					.first();
				if (notice) await ctx.db.patch(notice._id, { sentAt: Date.now() });
			}
		}
		await ctx.db.patch(id, {
			leaseToken: undefined,
			leaseUntil: undefined,
			...(error !== undefined
				? {
						lastError: error,
						nextAttemptAt: Date.now() + calculateSlackRetryDelayMs(item.attempts),
					}
				: {
						status: "sent" as const,
						sentAt: Date.now(),
						lastError: undefined,
						...(isDirectMessage(item) && { text: "" }),
					}),
		});
	},
});

export const pending = internalQuery({
	args: { now: v.number() },
	handler: (ctx, { now }) =>
		ctx.db
			.query("slackSystemDeliveries")
			.withIndex("by_status_and_nextAttemptAt", (q) =>
				q.eq("status", "pending").lte("nextAttemptAt", now),
			)
			.take(50),
});

const isDirectMessage = ({ channel }: MessageArgs) => /^[UW]/.test(channel);

async function deliver(ctx: ActionCtx, id: Id<"slackSystemDeliveries">) {
	const config = readSlackConfig();
	if (!config) return;
	const token = crypto.randomUUID();
	const item = await ctx.runMutation(internal.iam.notifications.claim, { id, token });
	if (!item) return;
	try {
		const slack = createSlackClient(config);
		const recover =
			!isDirectMessage(item) && (item.attempts > 0 || item.since < item._creationTime);
		if (!recover || !(await slack.hasMessage(item.channel, item.clientMsgId, item.since)))
			await slack.postMessage(item.channel, item.text, item.clientMsgId, true);
		await ctx.runMutation(internal.iam.notifications.complete, { id, token });
	} catch (error) {
		await ctx.runMutation(internal.iam.notifications.complete, {
			id,
			token,
			error: error instanceof Error ? error.message : "Slack delivery failed",
		});
		throw error;
	}
}

export const sendMessage = internalAction({
	args: { ...messageArgs, attempt: v.optional(v.number()) },
	returns: v.null(),
	handler: async (ctx, { attempt: _legacyAttempt, ...args }): Promise<null> => {
		const id: Id<"slackSystemDeliveries"> | null = await ctx.runMutation(
			internal.iam.notifications.enqueue,
			args,
		);
		if (id) await deliver(ctx, id);
		return null;
	},
});

export const retryPending = internalAction({
	args: {},
	handler: async (ctx): Promise<void> => {
		const items: Doc<"slackSystemDeliveries">[] = await ctx.runQuery(
			internal.iam.notifications.pending,
			{ now: Date.now() },
		);
		await items.reduce(async (previous, item) => {
			await previous;
			try {
				await deliver(ctx, item._id);
			} catch (error) {
				console.error(`Slack message ${item._id} remains pending`, error);
			}
		}, Promise.resolve());
	},
});
