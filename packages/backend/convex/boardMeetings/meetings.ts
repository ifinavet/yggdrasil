import { meetingPlanSchema, suggestDates } from "@workspace/shared/board-meetings";
import { docUrl, UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { osloToday } from "@workspace/shared/time";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, query } from "../functions";
import { literalUnion, parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { type Collision, currentSettings, loadCollisions, upcomingMeetings } from "./helper";
import {
	isSamePlan,
	type Meeting,
	noticeDate,
	type Plan,
	type Settings,
	startEpoch,
	toPlan,
} from "./rules";

const MAX_PAST = 30;
const ANNOUNCE_DELAY_MS = UNDO_WINDOW_MS + 5000;

const planArgs = { date: v.string(), time: v.string(), room: v.string() };

const meetingStatus = literalUnion([
	"held",
	"cancelled",
	"failed",
	"sent",
	"collides",
	"planned",
] as const);

const meetingRow = v.object({
	_id: v.id("boardMeetings"),
	...planArgs,
	status: meetingStatus,
	collision: v.optional(v.string()),
	noticeOn: v.optional(v.string()),
	error: v.optional(v.string()),
	docUrl: v.optional(v.string()),
	suggestions: v.array(v.string()),
});

type MeetingRow = Infer<typeof meetingRow>;

function noticeStatus(meeting: Meeting, collision: string | undefined): MeetingRow["status"] {
	if (meeting.cancelled) return "cancelled";
	if (meeting.lastError) return "failed";
	if (meeting.announced) return "sent";
	return collision ? "collides" : "planned";
}

function noticeOn(meeting: Meeting, settings: Settings | null, today: string) {
	if (meeting.announcedAt) return osloToday(meeting.announcedAt);
	if (!settings) return;
	const due = noticeDate(meeting, settings);
	return due < today ? today : due;
}

function baseRow(meeting: Meeting) {
	const { _id, date, time, room, docId } = meeting;
	return { _id, date, time, room, ...(docId && { docUrl: docUrl(docId) }) };
}

export const list = query({
	args: {},
	returns: v.object({
		configured: v.boolean(),
		upcoming: v.array(meetingRow),
		past: v.array(meetingRow),
	}),
	handler: async (ctx) => {
		await requireBoard(ctx);
		const now = Date.now();
		const today = osloToday(now);
		const [settings, meetings, collision, past] = await Promise.all([
			currentSettings(ctx),
			upcomingMeetings(ctx, today),
			loadCollisions(ctx, now),
			ctx.db
				.query("boardMeetings")
				.withIndex("by_date", (q) => q.lt("date", today))
				.order("desc")
				.take(MAX_PAST),
		]);
		const taken = meetings.filter(({ cancelled }) => !cancelled);
		return {
			configured: settings !== null,
			upcoming: meetings.map(
				(meeting): MeetingRow => ({
					...baseRow(meeting),
					status: noticeStatus(meeting, collision(meeting.date)),
					collision: collision(meeting.date),
					noticeOn: noticeOn(meeting, settings, today),
					error: meeting.lastError,
					suggestions: suggestDates(meeting.date, {
						today,
						collision,
						taken: taken.filter(({ _id }) => _id !== meeting._id).map(({ date }) => date),
					}),
				}),
			),
			past: past.map(
				(meeting): MeetingRow => ({
					...baseRow(meeting),
					status: meeting.cancelled ? "cancelled" : "held",
					suggestions: [],
				}),
			),
		};
	},
});

async function requireFreeDate(ctx: MutationCtx, plan: Plan, collision: Collision) {
	if (startEpoch(plan) <= Date.now()) throw new ConvexError("Velg et tidspunkt frem i tid.");
	const reason = collision(plan.date);
	if (reason) throw new ConvexError(`Datoen kolliderer med ${reason}. Velg en annen dato.`);
	const sameDay = await ctx.db
		.query("boardMeetings")
		.withIndex("by_date", (q) => q.eq("date", plan.date))
		.take(10);
	if (sameDay.some(({ cancelled }) => !cancelled))
		throw new ConvexError("Det er allerede et styremøte denne dagen.");
}

async function requireUpcoming(ctx: MutationCtx, meetingId: Id<"boardMeetings">) {
	await requireBoard(ctx);
	const meeting = await ctx.db.get(meetingId);
	if (!meeting) throw new ConvexError("Møtet ble ikke funnet.");
	if (startEpoch(meeting) <= Date.now()) throw new ConvexError("Møtet er allerede holdt.");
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
		...plan,
		lastError: undefined,
		previous: toPlan(meeting),
		announceAfter: Date.now() + ANNOUNCE_DELAY_MS,
	});
	await scheduleNotice(ctx, meeting._id);
}

export const create = mutation({
	args: planArgs,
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
	args: { meetingId: v.id("boardMeetings"), ...planArgs },
	returns: v.null(),
	handler: async (ctx, { meetingId, ...args }) => {
		const meeting = await requireUpcoming(ctx, meetingId);
		const plan = parseOrThrow(meetingPlanSchema, args, "Møtet er ugyldig.");
		if (isSamePlan(meeting, plan)) return null;
		if (plan.date !== meeting.date)
			await requireFreeDate(ctx, plan, await loadCollisions(ctx, Date.now()));
		else if (startEpoch(plan) <= Date.now()) throw new ConvexError("Velg et tidspunkt frem i tid.");
		await changePlan(ctx, meeting, plan);
		return null;
	},
});

export const cancel = mutation({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.null(),
	handler: async (ctx, { meetingId }) => {
		const meeting = await requireUpcoming(ctx, meetingId);
		await changePlan(ctx, meeting, { ...toPlan(meeting), cancelled: true });
		return null;
	},
});

export const undo = mutation({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.null(),
	handler: async (ctx, { meetingId }) => {
		await requireBoard(ctx);
		const meeting = await ctx.db.get(meetingId);
		if (!meeting?.previous || (meeting.announceAfter ?? 0) <= Date.now())
			throw new ConvexError("Det er for sent å angre. Flytt møtet på nytt.");
		await ctx.db.patch(meetingId, {
			cancelled: undefined,
			...meeting.previous,
			previous: undefined,
			announceAfter: undefined,
		});
		return null;
	},
});
