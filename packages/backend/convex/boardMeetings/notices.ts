import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import {
	formatSemesterDay,
	MINUTE_MS,
	osloToday,
	type SemesterRef,
	termOfDay,
} from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../functions";
import { enqueueSystemMessage } from "../iam/notifications";
import { bifrostOrigin } from "../lib/origins";
import { literalUnion } from "../lib/validators";
import { loadBoard } from "../users/organization/queries";
import { currentSettings, loadCollisions, upcomingMeetings } from "./helper";
import { noticeText } from "./messages";
import { type Meeting, pendingNotice, planOf } from "./rules";
import { planValidator } from "./schema";

const LEASE_MS = 5 * MINUTE_MS;
const LEADER = "Leder";
const PAST_CANDIDATES = 10;

export const noticeJob = v.object({
	meetingId: v.id("boardMeetings"),
	kind: literalUnion(["invitation", "change", "cancellation"] as const),
	plan: planValidator,
	announced: v.optional(planValidator),
	docId: v.optional(v.string()),
	channelId: v.string(),
	templateId: v.string(),
	folders: v.array(v.string()),
	chair: v.string(),
	board: v.array(v.string()),
	previousMinutes: v.optional(v.object({ date: v.string(), docId: v.string() })),
});

export type NoticeJob = Infer<typeof noticeJob>;

function folderNames({ year, term }: SemesterRef) {
	return [String(year), `${term === "autumn" ? "H" : "V"}${String(year).slice(-2)}`];
}

async function previousMinutes(ctx: QueryCtx, { date }: Meeting) {
	const earlier = await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.lt("date", date))
		.order("desc")
		.take(PAST_CANDIDATES);
	const meeting = earlier.find(({ docId, cancelled }) => docId && !cancelled);
	return meeting?.docId ? { date: meeting.date, docId: meeting.docId } : undefined;
}

export const startDue = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const settings = await currentSettings(ctx);
		if (!settings) return null;
		const now = Date.now();
		const [meetings, collision] = await Promise.all([
			upcomingMeetings(ctx, osloToday(now)),
			loadCollisions(ctx, now),
		]);
		const due = meetings.filter(
			(meeting) => pendingNotice(meeting, settings, collision(meeting.date), now) !== null,
		);
		await Promise.all(
			due.map(({ _id }) =>
				ctx.scheduler.runAfter(0, internal.boardMeetings.actions.sendNotice, { meetingId: _id }),
			),
		);
		return null;
	},
});

export const claim = internalMutation({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.union(noticeJob, v.null()),
	handler: async (ctx, { meetingId }): Promise<NoticeJob | null> => {
		const now = Date.now();
		const [meeting, settings, collision] = await Promise.all([
			ctx.db.get(meetingId),
			currentSettings(ctx),
			loadCollisions(ctx, now),
		]);
		if (!meeting || !settings || (meeting.leaseUntil ?? 0) > now) return null;
		const kind = pendingNotice(meeting, settings, collision(meeting.date), now);
		if (!kind) return null;
		await ctx.db.patch(meetingId, { leaseUntil: now + LEASE_MS });
		const board = (await loadBoard(ctx)).flatMap(({ user, position }) =>
			user ? [{ firstName: user.firstName, position: position.name }] : [],
		);
		return {
			meetingId,
			kind,
			plan: planOf(meeting),
			announced: meeting.announced,
			docId: meeting.docId,
			channelId: meeting.channelId ?? settings.channel.id,
			templateId: settings.template.id,
			folders: folderNames(termOfDay(meeting.date)),
			chair: board.find(({ position }) => position === LEADER)?.firstName ?? "",
			board: board.map(({ firstName }) => firstName),
			previousMinutes: await previousMinutes(ctx, meeting),
		};
	},
});

export const complete = internalMutation({
	args: { job: noticeJob, docId: v.string() },
	returns: v.null(),
	handler: async (ctx, { job, docId }) => {
		const meeting = await ctx.db.get(job.meetingId);
		if (!meeting) return null;
		const revision = (meeting.revision ?? 0) + 1;
		await ctx.db.patch(meeting._id, {
			docId,
			channelId: job.channelId,
			announced: job.plan,
			announcedAt: meeting.announcedAt ?? Date.now(),
			revision,
			leaseUntil: undefined,
			lastError: undefined,
		});
		await enqueueSystemMessage(ctx, {
			channel: job.channelId,
			text: noticeText(job.kind, job.plan, job.announced, docId),
			clientMsgId: `board-meeting:${meeting._id}:${revision}`,
		});
		return null;
	},
});

async function alertFailure(ctx: MutationCtx, meeting: Meeting) {
	await enqueueSystemMessage(ctx, {
		channel: SYSTEM_ALERTS_CHANNEL,
		text: [
			`*Innkallingen til styremøtet ${formatSemesterDay(meeting.date, "longNoYear")} kunne ikke sendes*`,
			"Bifrost prøver igjen hvert 15. minutt.",
			`<${bifrostOrigin()}/meetings|Se feilen i Bifrost>`,
		].join("\n"),
		clientMsgId: `board-meeting-failed:${meeting._id}`,
	});
}

export const fail = internalMutation({
	args: { meetingId: v.id("boardMeetings"), error: v.string() },
	returns: v.null(),
	handler: async (ctx, { meetingId, error }) => {
		const meeting = await ctx.db.get(meetingId);
		if (!meeting) return null;
		await ctx.db.patch(meetingId, { leaseUntil: undefined, lastError: error });
		await alertFailure(ctx, meeting);
		return null;
	},
});

export async function isObsoleteNotice(
	ctx: QueryCtx,
	meetingId: Id<"boardMeetings"> | null,
	revision: number,
) {
	const meeting = meetingId && (await ctx.db.get(meetingId));
	return !meeting || meeting.revision !== revision || meeting.date < osloToday(Date.now());
}
