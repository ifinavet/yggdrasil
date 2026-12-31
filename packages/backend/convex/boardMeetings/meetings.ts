import { meetingPlanSchema, suggestDates } from "@workspace/shared/board-meetings";
import { buildDocUrl, UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { getOsloDay } from "@workspace/shared/time";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { buildLiteralUnion, parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { type CollisionLookup, loadCollisions, loadSeries, type Series } from "./helper";
import {
	calculateNoticeDate,
	calculateStartTime,
	isSamePlan,
	type Meeting,
	type Plan,
	type Settings,
	toPlan,
} from "./rules";
import { findBoardChair, listBoardMembers, loadSecretaryNames } from "./secretaries";
import { countStraffepils } from "./straffepils";

const ANNOUNCE_DELAY_MS = UNDO_WINDOW_MS + 5000;

const planSlotFields = { date: v.string(), time: v.string(), room: v.string() };

const meetingStatus = buildLiteralUnion([
	"held",
	"cancelled",
	"failed",
	"sent",
	"collides",
	"planned",
] as const);

const meetingRow = v.object({
	_id: v.id("boardMeetings"),
	...planSlotFields,
	status: meetingStatus,
	collision: v.optional(v.string()),
	noticeDate: v.optional(v.string()),
	noticeOn: v.optional(v.string()),
	error: v.optional(v.string()),
	secretary: v.optional(v.string()),
	secretaryId: v.optional(v.id("users")),
	docUrl: v.optional(v.string()),
	suggestions: v.array(v.string()),
});

const boardMember = v.object({ userId: v.id("users"), name: v.string() });

type MeetingRow = Infer<typeof meetingRow>;

function getNoticeStatus(meeting: Meeting, collision: string | undefined): MeetingRow["status"] {
	if (meeting.cancelled) return "cancelled";
	if (meeting.lastError) return "failed";
	if (meeting.announced) return "sent";
	return collision ? "collides" : "planned";
}

function resolveNoticeDate(meeting: Meeting, settings: Settings | null, today: string) {
	if (meeting.announcedAt) return getOsloDay(meeting.announcedAt);
	if (!settings) return;
	const due = calculateNoticeDate(meeting, settings);
	return due < today ? today : due;
}

async function createRowBuilder(ctx: QueryCtx, series: Series, meetings: readonly Meeting[]) {
	const { today, settings, upcoming, findCollision, board, findSecretary } = series;
	const names = await loadSecretaryNames(
		ctx,
		board,
		meetings.flatMap((meeting) => findSecretary(meeting) ?? []),
	);
	const activeMeetings = upcoming.filter(({ cancelled }) => !cancelled);

	return (meeting: Meeting): MeetingRow => {
		const { _id, date, time, room, docId, cancelled, lastError } = meeting;
		const secretary = findSecretary(meeting);
		const row = {
			_id,
			date,
			time,
			room,
			secretary: secretary && names.get(secretary),
			secretaryId: secretary,
			docUrl: docId && buildDocUrl(docId),
		};
		if (date < today) return { ...row, status: cancelled ? "cancelled" : "held", suggestions: [] };
		const noticeDate = resolveNoticeDate(meeting, settings, today);
		return {
			...row,
			status: getNoticeStatus(meeting, findCollision(date)),
			collision: findCollision(date),
			noticeDate,
			noticeOn: noticeDate,
			error: lastError,
			suggestions: suggestDates(date, {
				today,
				findCollision,
				meetingDates: activeMeetings
					.filter((other) => other._id !== _id)
					.map((other) => other.date),
			}),
		};
	};
}

export const list = query({
	args: {},
	returns: v.object({
		configured: v.boolean(),
		upcoming: v.array(meetingRow),
		past: v.array(meetingRow),
		board: v.array(boardMember),
	}),
	handler: async (ctx) => {
		await requireBoard(ctx);
		const series = await loadSeries(ctx, Date.now());
		const { settings, upcoming, past } = series;
		const toRow = await createRowBuilder(ctx, series, [...upcoming, ...past]);
		return {
			configured: settings !== null,
			upcoming: upcoming.map(toRow),
			past: past.map(toRow),
			board: series.board.map(({ userId, name }) => ({ userId, name })),
		};
	},
});

export const get = query({
	args: { meetingId: v.string() },
	returns: v.union(
		v.null(),
		v.object({
			meeting: meetingRow,
			chair: v.optional(v.string()),
			board: v.array(boardMember),
			straffepils: v.array(v.object({ name: v.string(), count: v.number() })),
		}),
	),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const meetingId = ctx.db.normalizeId("boardMeetings", args.meetingId);
		const meeting = meetingId && (await ctx.db.get(meetingId));
		if (!meeting) return null;
		const series = await loadSeries(ctx, Date.now());
		const { board } = series;
		const row = (await createRowBuilder(ctx, series, [meeting]))(meeting);
		const chairId = row.status === "held" ? meeting.chair : findBoardChair(board)?.userId;
		const straffepils = await countStraffepils(ctx, meeting);
		const names = await loadSecretaryNames(ctx, board, [
			...(chairId ? [chairId] : []),
			...straffepils.keys(),
		]);
		return {
			meeting: row,
			chair: chairId && names.get(chairId),
			board: board.map(({ userId, name }) => ({ userId, name })),
			straffepils: [...straffepils].flatMap(([userId, count]) => {
				const name = names.get(userId);
				return name ? [{ name, count }] : [];
			}),
		};
	},
});

async function requireFreeDate(ctx: MutationCtx, plan: Plan, findCollision: CollisionLookup) {
	if (calculateStartTime(plan) <= Date.now())
		throw new ConvexError("Velg et tidspunkt frem i tid.");
	const reason = findCollision(plan.date);
	if (reason) throw new ConvexError(`Datoen kolliderer med ${reason}. Velg en annen dato.`);
	const dayMeetings = await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.eq("date", plan.date))
		.take(10);
	if (dayMeetings.some(({ cancelled }) => !cancelled))
		throw new ConvexError("Det er allerede et styremøte denne dagen.");
}

async function requireUpcomingMeeting(ctx: MutationCtx, meetingId: Id<"boardMeetings">) {
	await requireBoard(ctx);
	const meeting = await ctx.db.get(meetingId);
	if (!meeting) throw new ConvexError("Møtet ble ikke funnet.");
	if (calculateStartTime(meeting) <= Date.now()) throw new ConvexError("Møtet er allerede holdt.");
	if (meeting.cancelled) throw new ConvexError("Møtet er avlyst.");
	return meeting;
}

async function scheduleNotice(ctx: MutationCtx, meetingId: Id<"boardMeetings">) {
	await ctx.scheduler.runAfter(ANNOUNCE_DELAY_MS, internal.boardMeetings.actions.sendNotice, {
		meetingId,
	});
}

async function changePlan(ctx: MutationCtx, meeting: Meeting, plan: Plan) {
	await ctx.db.patch(meeting._id, {
		cancelled: undefined,
		secretary: undefined,
		...plan,
		lastError: undefined,
		previous: toPlan(meeting),
		announceAfter: Date.now() + ANNOUNCE_DELAY_MS,
	});
	await scheduleNotice(ctx, meeting._id);
}

export const create = mutation({
	args: planSlotFields,
	returns: v.id("boardMeetings"),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const plan = parseOrThrow(meetingPlanSchema, args, "Møtet er ugyldig.");
		await requireFreeDate(ctx, plan, await loadCollisions(ctx, Date.now()));
		const meetingId = await ctx.db.insert("boardMeetings", plan);
		await scheduleNotice(ctx, meetingId);
		return meetingId;
	},
});

export const reschedule = mutation({
	args: { meetingId: v.id("boardMeetings"), ...planSlotFields },
	returns: v.null(),
	handler: async (ctx, { meetingId, ...args }) => {
		const meeting = await requireUpcomingMeeting(ctx, meetingId);
		const plan = {
			...toPlan(meeting),
			...parseOrThrow(meetingPlanSchema, args, "Møtet er ugyldig."),
		};
		if (isSamePlan(meeting, plan)) return null;
		if (plan.date !== meeting.date)
			await requireFreeDate(ctx, plan, await loadCollisions(ctx, Date.now()));
		else if (calculateStartTime(plan) <= Date.now())
			throw new ConvexError("Velg et tidspunkt frem i tid.");
		await changePlan(ctx, meeting, plan);
		return null;
	},
});

export const setSecretary = mutation({
	args: { meetingId: v.id("boardMeetings"), userId: v.id("users") },
	returns: v.null(),
	handler: async (ctx, { meetingId, userId }) => {
		const meeting = await requireUpcomingMeeting(ctx, meetingId);
		if (!(await listBoardMembers(ctx)).some((member) => member.userId === userId))
			throw new ConvexError("Referenten må sitte i styret.");
		if (meeting.secretary === userId) return null;
		await changePlan(ctx, meeting, { ...toPlan(meeting), secretary: userId });
		return null;
	},
});

export const cancel = mutation({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.null(),
	handler: async (ctx, { meetingId }) => {
		const meeting = await requireUpcomingMeeting(ctx, meetingId);
		await changePlan(ctx, meeting, { ...toPlan(meeting), cancelled: true });
		return null;
	},
});

export const undo = mutation({
	args: { meetingId: v.id("boardMeetings"), announceAfter: v.optional(v.number()) },
	returns: v.null(),
	handler: async (ctx, { meetingId, announceAfter }) => {
		await requireBoard(ctx);
		const meeting = await ctx.db.get(meetingId);
		if (!meeting?.previous || (meeting.announceAfter ?? 0) <= Date.now())
			throw new ConvexError("Det er for sent å angre. Flytt møtet på nytt.");
		if (announceAfter !== undefined && meeting.announceAfter !== announceAfter)
			throw new ConvexError("Møtet er endret på nytt, så denne endringen kan ikke angres.");
		await ctx.db.patch(meetingId, {
			cancelled: undefined,
			secretary: meeting.announced?.secretary,
			...meeting.previous,
			previous: undefined,
			announceAfter: undefined,
		});
		return null;
	},
});
