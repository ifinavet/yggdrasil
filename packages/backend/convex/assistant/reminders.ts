import { escapeSlack } from "@workspace/shared/slack/alerts";
import { DAY_MS, getOsloDay } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { hasUserRole, internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "../functions";
import { findSlackUserId } from "../iam/accounts";
import { enqueueSystemMessage } from "../iam/notifications";
import { getBifrostOrigin } from "../lib/origins";
import { loadEventTasks } from "./eventTasks";

export const MAX_REMINDERS = 50;
const MAX_SUBSCRIBERS = 200;
const MAX_LISTED_TASKS = 15;

export const listReminders = (ctx: QueryCtx, userId: Id<"users">) =>
	ctx.db
		.query("assistantReminders")
		.withIndex("by_userId_and_remindAt", (q) => q.eq("userId", userId))
		.take(MAX_REMINDERS);

const queryDeadlineNotices = (ctx: QueryCtx, userId: Id<"users">) =>
	ctx.db.query("assistantDeadlineNotices").withIndex("by_userId", (q) => q.eq("userId", userId));

export const hasDeadlineNotices = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await queryDeadlineNotices(ctx, userId).first()) !== null;

export async function requireSlackUserId(ctx: QueryCtx, userId: Id<"users">) {
	const slackUserId = await findSlackUserId(ctx, userId);
	if (!slackUserId)
		throw new ConvexError(
			"Påminnelser kommer på Slack, og Bifrost finner ikke Slack-kontoen til brukeren.",
		);
	return slackUserId;
}

export async function createReminder(
	ctx: MutationCtx,
	reminder: Pick<Doc<"assistantReminders">, "userId" | "text" | "remindAt">,
) {
	const reminderId = await ctx.db.insert("assistantReminders", reminder);
	await ctx.scheduler.runAt(reminder.remindAt, internal.assistant.reminders.send, { reminderId });
}

export const removeReminder = (ctx: MutationCtx, id: Id<"assistantReminders">) => ctx.db.delete(id);

export async function setDeadlineNotices(
	ctx: MutationCtx,
	userId: Id<"users">,
	isEnabled: boolean,
) {
	const notice = await queryDeadlineNotices(ctx, userId).first();
	if (isEnabled && !notice) await ctx.db.insert("assistantDeadlineNotices", { userId });
	if (!isEnabled && notice) await ctx.db.delete(notice._id);
}

export async function eraseReminders(ctx: MutationCtx, userId: Id<"users">) {
	for (const { _id } of await listReminders(ctx, userId)) await removeReminder(ctx, _id);
	await setDeadlineNotices(ctx, userId, false);
}

export const list = internalQuery({
	args: {},
	returns: v.object({
		hasDeadlineNotices: v.boolean(),
		reminders: v.array(v.object({ text: v.string(), remindAt: v.number() })),
	}),
	handler: async (ctx) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		return {
			hasDeadlineNotices: await hasDeadlineNotices(ctx, userId),
			reminders: (await listReminders(ctx, userId)).map(({ text, remindAt }) => ({
				text,
				remindAt,
			})),
		};
	},
});

async function sendDirectMessage(
	ctx: MutationCtx,
	userId: Id<"users">,
	message: { text: string; clientMsgId: string },
) {
	const slackUserId = await findSlackUserId(ctx, userId);
	if (slackUserId && (await hasUserRole(ctx, userId, internalRoles)))
		await enqueueSystemMessage(ctx, { channel: slackUserId, ...message });
}

export const send = internalMutation({
	args: { reminderId: v.id("assistantReminders") },
	returns: v.null(),
	handler: async (ctx, { reminderId }) => {
		const reminder = await ctx.db.get(reminderId);
		if (!reminder) return null;
		await sendDirectMessage(ctx, reminder.userId, {
			text: `⏰ Du ba meg minne deg på dette:\n${escapeSlack(reminder.text)}`,
			clientMsgId: `reminder:${reminderId}`,
		});
		await removeReminder(ctx, reminderId);
		return null;
	},
});

export const startDeadlineNotices = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const subscribers = await ctx.db.query("assistantDeadlineNotices").take(MAX_SUBSCRIBERS);
		for (const { userId } of subscribers)
			await ctx.scheduler.runAfter(0, internal.assistant.reminders.sendDeadlineNotice, { userId });
		return null;
	},
});

export const sendDeadlineNotice = internalMutation({
	args: { userId: v.id("users") },
	returns: v.null(),
	handler: async (ctx, { userId }) => {
		const now = Date.now();
		const today = getOsloDay(now);
		const dayNames = new Map([
			[today, "i dag"],
			[getOsloDay(now + DAY_MS), "i morgen"],
		]);
		const { events } = await loadEventTasks(ctx, { userId, now });
		const lines = events.flatMap(({ eventId, title, remainingSteps }) =>
			remainingSteps.flatMap(({ label, dueDate }) => {
				const dayName = dueDate && dayNames.get(dueDate);
				return dayName
					? [
							`• ${escapeSlack(label)}, ${dayName}: <${getBifrostOrigin()}/events/${eventId}|${escapeSlack(title)}>`,
						]
					: [];
			}),
		);
		if (lines.length > 0)
			await sendDirectMessage(ctx, userId, {
				text: ["📌 Frister på arrangementene dine:", ...lines.slice(0, MAX_LISTED_TASKS)].join(
					"\n",
				),
				clientMsgId: `deadlines:${userId}:${today}`,
			});
		return null;
	},
});
