import { getMeetingSemester } from "@workspace/shared/board-meetings";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { formatDay, getOsloDay, MINUTE_MS, type SemesterRef } from "@workspace/shared/time";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../functions";
import { enqueueSystemMessage } from "../iam/notifications";
import { getBifrostOrigin } from "../lib/origins";
import { buildLiteralUnion } from "../lib/validators";
import { findLatestArchived } from "./archive";
import {
	findSettings,
	findUpcomingMeetings,
	loadCollisions,
	loadSeries,
	type Series,
} from "./helper";
import { formatNoticeText } from "./messages";
import { findPendingNotice, type Meeting, toPlan } from "./rules";
import { planValidator } from "./schema";
import { findBoardChair, loadSecretaryNames } from "./secretaries";

const LEASE_MS = 5 * MINUTE_MS;

export const noticeJob = v.object({
	meetingId: v.id("boardMeetings"),
	kind: buildLiteralUnion(["invitation", "change", "cancellation"] as const),
	plan: planValidator,
	announced: v.optional(planValidator),
	docId: v.optional(v.string()),
	channelId: v.string(),
	templateId: v.string(),
	folders: v.array(v.string()),
	chair: v.string(),
	chairId: v.optional(v.id("users")),
	secretary: v.optional(v.string()),
	announcedSecretary: v.optional(v.string()),
	board: v.array(v.string()),
	previousMinutes: v.optional(v.object({ date: v.string(), docId: v.string() })),
});

export type NoticeJob = Infer<typeof noticeJob>;

function buildFolderNames({ year, term }: SemesterRef) {
	return [String(year), `${term === "autumn" ? "H" : "V"}${String(year).slice(-2)}`];
}

async function findPreviousMinutes(ctx: QueryCtx, { past, upcoming }: Series, { date }: Meeting) {
	const meeting =
		[...[...upcoming].reverse(), ...past].find(
			(earlier) => earlier.date < date && earlier.docId && !earlier.cancelled,
		) ?? (await findLatestArchived(ctx));
	return meeting?.docId ? { date: meeting.date, docId: meeting.docId } : undefined;
}

export const startDueNotices = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const settings = await findSettings(ctx);
		if (!settings) return;
		const now = Date.now();
		const [meetings, findCollision] = await Promise.all([
			findUpcomingMeetings(ctx, getOsloDay(now)),
			loadCollisions(ctx, now),
		]);
		const dueMeetings = meetings.filter(
			(meeting) => findPendingNotice(meeting, settings, findCollision(meeting.date), now) !== null,
		);
		await Promise.all(
			dueMeetings.map(({ _id }) =>
				ctx.scheduler.runAfter(0, internal.boardMeetings.actions.sendNotice, { meetingId: _id }),
			),
		);
	},
});

export const claim = internalMutation({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.union(noticeJob, v.null()),
	handler: async (ctx, { meetingId }): Promise<NoticeJob | null> => {
		const now = Date.now();
		const [meeting, series] = await Promise.all([ctx.db.get(meetingId), loadSeries(ctx, now)]);
		const { settings, findCollision, board, findSecretary } = series;
		if (!meeting || !settings || (meeting.leaseUntil ?? 0) > now) return null;
		const kind = findPendingNotice(meeting, settings, findCollision(meeting.date), now);
		if (!kind) return null;
		await ctx.db.patch(meetingId, { leaseUntil: now + LEASE_MS });
		const { announced } = meeting;
		const secretary = findSecretary(meeting);
		const chair = findBoardChair(board);
		const names = await loadSecretaryNames(
			ctx,
			board,
			[secretary, announced?.secretary].filter((userId) => userId !== undefined),
		);
		return {
			meetingId,
			kind,
			plan: toPlan({ ...meeting, secretary }),
			announced,
			docId: meeting.docId,
			channelId: meeting.channelId ?? settings.channel.id,
			templateId: settings.template.id,
			folders: buildFolderNames(getMeetingSemester(meeting.date)),
			chair: chair?.name ?? "",
			chairId: chair?.userId,
			secretary: secretary && names.get(secretary),
			announcedSecretary: announced?.secretary && names.get(announced.secretary),
			board: board.map(({ name }) => name),
			previousMinutes: await findPreviousMinutes(ctx, series, meeting),
		};
	},
});

export const complete = internalMutation({
	args: { job: noticeJob, docId: v.string() },
	returns: v.null(),
	handler: async (ctx, { job, docId }) => {
		const meeting = await ctx.db.get(job.meetingId);
		if (!meeting) return;
		const revision = (meeting.revision ?? 0) + 1;
		await ctx.db.patch(meeting._id, {
			docId,
			channelId: job.channelId,
			announced: job.plan,
			secretary: meeting.secretary ?? job.plan.secretary,
			chair: job.chairId ?? meeting.chair,
			announcedAt: meeting.announcedAt ?? Date.now(),
			revision,
			leaseUntil: undefined,
			lastError: undefined,
		});
		await enqueueSystemMessage(ctx, {
			channel: job.channelId,
			text: formatNoticeText(job.kind, job.plan, job.announced, docId, job.secretary),
			clientMsgId: `board-meeting:${meeting._id}:${revision}`,
		});
	},
});

async function alertFailure(ctx: MutationCtx, meeting: Meeting) {
	await enqueueSystemMessage(ctx, {
		channel: SYSTEM_ALERTS_CHANNEL,
		text: [
			`*Innkallingen til styremøtet ${formatDay(meeting.date, "longNoYear")} kunne ikke sendes*`,
			"Bifrost prøver igjen hvert 15. minutt.",
			`<${getBifrostOrigin()}/meetings|Se feilen i Bifrost>`,
		].join("\n"),
		clientMsgId: `board-meeting-failed:${meeting._id}`,
	});
}

export const fail = internalMutation({
	args: { meetingId: v.id("boardMeetings"), error: v.string() },
	returns: v.null(),
	handler: async (ctx, { meetingId, error }) => {
		const meeting = await ctx.db.get(meetingId);
		if (!meeting) return;
		await ctx.db.patch(meetingId, { leaseUntil: undefined, lastError: error });
		await alertFailure(ctx, meeting);
	},
});

export async function isObsoleteNotice(
	ctx: QueryCtx,
	meetingId: Id<"boardMeetings"> | null,
	revision: number,
) {
	const meeting = meetingId && (await ctx.db.get(meetingId));
	return meeting?.revision !== revision || meeting.date < getOsloDay(Date.now());
}

export { startDueNotices as startDue };
