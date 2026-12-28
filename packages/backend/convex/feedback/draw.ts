import { isUioEmail, normalizeEmail } from "@workspace/shared/iam";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { eventsInSemester } from "../events/helper";
import { eventSemesterValidator } from "../events/queries";
import { type QueryCtx, query } from "../functions";
import { accountStages, isCurrentStage } from "../iam/schema";
import { latestCampaign } from "./delivery/campaigns";

const MAX_MEMBERS = 500;
const CURRENT_STAGES = accountStages.members.map(({ value }) => value).filter(isCurrentStage);

function displayUsername(email: string) {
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

async function eventRespondents(ctx: QueryCtx, eventId: Id<"events">) {
	const campaign = await latestCampaign(ctx, eventId);
	if (!campaign) return [];
	const invites = await ctx.db
		.query("feedbackInvites")
		.withIndex("by_campaignId_and_responded", (index) =>
			index.eq("campaignId", campaign._id).eq("responded", true),
		)
		.collect();
	return invites.flatMap(({ userId }) => userId ?? []);
}

export const candidates = query({
	args: { semester: eventSemesterValidator, year: v.number() },
	handler: async (ctx, { semester, year }) => {
		await requireRole(ctx, adminRoles);
		const [events, members] = await Promise.all([
			eventsInSemester(ctx, semester, year),
			loadMembers(ctx),
		]);
		const respondents = await Promise.all(events.map(({ _id }) => eventRespondents(ctx, _id)));
		const userIds = [...new Set(respondents.flat())].filter(
			(userId) => !members.userIds.has(userId),
		);
		const users = await Promise.all(userIds.map((userId) => ctx.db.get(userId)));
		return {
			answeredEvents: respondents.filter(({ length }) => length > 0).length,
			candidates: users
				.flatMap((user) => {
					if (!user || user.deleted || members.emails.has(normalizeEmail(user.email))) return [];
					return {
						userId: user._id,
						name: `${user.firstName} ${user.lastName}`,
						username: displayUsername(user.email),
					};
				})
				.sort((first, second) => first.name.localeCompare(second.name, "nb")),
		};
	},
});
