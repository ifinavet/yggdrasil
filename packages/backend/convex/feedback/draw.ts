import { isUioEmail, normalizeEmail } from "@workspace/shared/iam";
import type { CalendarSemester } from "@workspace/shared/time";
import { pickRandomIndex } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { loadSemesterEvents } from "../events/helper";
import { eventSemesterValidator } from "../events/queries";
import { mutation, type QueryCtx, query } from "../functions";
import { accountStages, isCurrentStage } from "../iam/schema";
import { formatFullName } from "../users/names";
import { findLatestCampaign } from "./delivery/campaigns";

const MAX_MEMBERS = 500;
const CURRENT_STAGES = accountStages.members.map(({ value }) => value).filter(isCurrentStage);

const semesterArgs = { semester: eventSemesterValidator, year: v.number() };

function formatUsername(email: string) {
	const normalized = normalizeEmail(email);
	return isUioEmail(normalized) ? normalized.slice(0, normalized.lastIndexOf("@")) : normalized;
}

async function loadMembers(ctx: QueryCtx) {
	const [internals, accessRights, accounts] = await Promise.all([
		ctx.db.query("internals").take(MAX_MEMBERS),
		ctx.db.query("accessRights").take(MAX_MEMBERS),
		Promise.all(
			CURRENT_STAGES.map((stage) =>
				ctx.db
					.query("memberAccounts")
					.withIndex("by_stage", (index) => index.eq("stage", stage))
					.take(MAX_MEMBERS),
			),
		),
	]);
	return {
		userIds: new Set([...internals, ...accessRights].map(({ userId }) => userId)),
		emails: new Set(
			accounts.flat().flatMap(({ workspaceEmail, uioEmail }) => [workspaceEmail, uioEmail]),
		),
	};
}

async function findEventRespondents(ctx: QueryCtx, eventId: Id<"events">) {
	const campaign = await findLatestCampaign(ctx, eventId);
	if (!campaign) return [];
	const invites = await ctx.db
		.query("feedbackInvites")
		.withIndex("by_campaignId_and_responded", (index) =>
			index.eq("campaignId", campaign._id).eq("responded", true),
		)
		.collect();
	return invites.flatMap(({ userId }) => userId ?? []);
}

function buildDrawPerson(user: Doc<"users">) {
	return {
		userId: user._id,
		name: formatFullName(user),
		username: formatUsername(user.email),
	};
}

async function loadCandidates(ctx: QueryCtx, { semester, year }: CalendarSemester) {
	const [events, members] = await Promise.all([
		loadSemesterEvents(ctx, semester, year),
		loadMembers(ctx),
	]);
	const respondents = await Promise.all(events.map(({ _id }) => findEventRespondents(ctx, _id)));
	const userIds = [...new Set(respondents.flat())].filter((userId) => !members.userIds.has(userId));
	const users = await Promise.all(userIds.map((userId) => ctx.db.get(userId)));
	return {
		answeredEvents: respondents.filter(({ length }) => length > 0).length,
		candidates: users
			.flatMap((user) =>
				user && !user.deleted && !members.emails.has(normalizeEmail(user.email))
					? buildDrawPerson(user)
					: [],
			)
			.sort((first, second) => first.name.localeCompare(second.name, "nb")),
	};
}

async function findDraw(ctx: QueryCtx, { semester, year }: CalendarSemester) {
	return await ctx.db
		.query("giftCardDraws")
		.withIndex("by_year_and_semester", (index) => index.eq("year", year).eq("semester", semester))
		.unique();
}

async function loadWinner(ctx: QueryCtx, semester: CalendarSemester) {
	const draw = await findDraw(ctx, semester);
	if (!draw) return null;
	const [winner, drawer] = await Promise.all([ctx.db.get(draw.winnerId), ctx.db.get(draw.drawnBy)]);
	return (
		winner && {
			...buildDrawPerson(winner),
			drawnAt: draw.drawnAt,
			drawnBy: drawer && buildDrawPerson(drawer).name,
		}
	);
}

export const overview = query({
	args: semesterArgs,
	handler: async (ctx, semester) => {
		await requireRole(ctx, adminRoles);
		const [candidates, winner] = await Promise.all([
			loadCandidates(ctx, semester),
			loadWinner(ctx, semester),
		]);
		return { ...candidates, winner };
	},
});

export const drawWinner = mutation({
	args: semesterArgs,
	handler: async (ctx, semester) => {
		const admin = await requireRole(ctx, adminRoles);
		if (await findDraw(ctx, semester))
			throw new ConvexError("Vinneren for dette semesteret er allerede trukket.");
		const { candidates } = await loadCandidates(ctx, semester);
		const winner = candidates[pickRandomIndex(candidates.length)];
		if (!winner) throw new ConvexError("Ingen kan trekkes for dette semesteret.");
		await ctx.db.insert("giftCardDraws", {
			...semester,
			winnerId: winner.userId,
			drawnBy: admin._id,
			drawnAt: Date.now(),
		});
	},
});
