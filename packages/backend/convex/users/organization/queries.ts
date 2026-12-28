import { BOARD_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { NO_POSITION, UNRANKED } from "@workspace/shared/organization/position";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	adminRoles,
	getAssignedAccessRole,
	internalRoles,
	requireRole,
	userHasRole,
} from "../../auth/accessRights";
import { type QueryCtx, query } from "../../functions";
import { usersWithEmail } from "../../iam/accounts";
import { accountName } from "../../iam/names";
import { fullName } from "../names";
import { studentForUser } from "../students/helper";
import { onboardingContact } from "./former";
import { heldPosition, isOnBoard, positionByName } from "./heldPosition";
import { internalForCaller } from "./helper";
import { groupName } from "./membership";

const MAX_PENDING = 200;

export const getBoardMemberByPosition = query({
	args: {
		position: v.string(),
	},
	handler: async (ctx, { position }) => {
		const held = await positionByName(ctx, position);
		if (!held) return null;
		const member = await ctx.db
			.query("internals")
			.withIndex("by_positionId", (q) => q.eq("positionId", held._id))
			.first();

		if (!member) {
			return null;
		}

		const user = await ctx.db.get(member.userId);
		if (!user) {
			throw new Error(`User not found for board member with ID: ${member._id}`);
		}

		return {
			position: held.name,
			positionEmail: held.email,
			firstName: user.firstName,
			lastName: user.lastName,
			email: user.email,
			image: user.image,
		};
	},
});

export async function loadBoard(ctx: QueryCtx) {
	const members = (await ctx.db.query("internals").collect()).filter(isOnBoard);
	const board = await Promise.all(
		members.map(async (member) => {
			const [user, position] = await Promise.all([
				ctx.db.get(member.userId),
				heldPosition(ctx, member),
			]);
			return { member, user, position };
		}),
	);
	return board.sort((a, b) => (a.position.rank ?? UNRANKED) - (b.position.rank ?? UNRANKED));
}

export const getTheBoard = query({
	handler: async (ctx) =>
		Promise.all(
			(await loadBoard(ctx)).map(async ({ member, user, position }) => ({
				_id: member._id,
				userId: member.userId,
				position: position.name,
				group: await groupName(ctx, member),
				positionEmail: position.email,
				rank: position.rank,
				fullName: (user && `${user.firstName} ${user.lastName}`) ?? "Styremedlem",
				email: user?.email ?? BOARD_CONTACT_EMAIL,
				image: user?.image,
			})),
		),
});

export const getById = query({
	args: {
		id: v.id("internals"),
	},
	handler: async (ctx, { id }) => {
		await requireRole(ctx, adminRoles);

		const internal = await ctx.db.get(id);
		if (!internal) {
			throw new ConvexError(`Fant ikke det interne medlemmet med ID: ${id}.`);
		}

		const user = await ctx.db.get(internal.userId);
		if (!user) {
			throw new ConvexError(`Fant ikke brukeren til det interne medlemmet med ID: ${id}.`);
		}

		const rights = await ctx.db
			.query("accessRights")
			.withIndex("by_userId", (q) => q.eq("userId", internal.userId))
			.first();

		return {
			...internal,
			group: await groupName(ctx, internal),
			fullName: `${user.firstName} ${user.lastName}`,
			email: user.email,
			image: user.image,
			accessRights: rights?.role,
		};
	},
});

export const getAll = query({
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);

		const internals = await ctx.db.query("internals").collect();

		return await Promise.all(
			internals.map(async (member) => {
				const { _id, userId, semesterPlanAccess } = member;
				const user = await ctx.db.get(userId);
				return {
					_id,
					userId,
					position: (await heldPosition(ctx, member)).name,
					group: await groupName(ctx, member),
					semesterPlanAccess,
					fullName: user ? `${user.firstName} ${user.lastName}` : "Ukjent, Error",
				};
			}),
		);
	},
});

async function getStudyProgram(
	ctx: QueryCtx,
	userId: Id<"users"> | undefined,
	uioEmail: string | undefined,
) {
	const own = userId ? await studentForUser(ctx, userId) : null;
	if (own || !uioEmail) return own?.studyProgram;
	const users = await usersWithEmail(ctx, [uioEmail]);
	const students = await Promise.all(users.map(({ _id }) => studentForUser(ctx, _id)));
	return students.find((student) => student !== null)?.studyProgram;
}

async function managementDetails(
	ctx: QueryCtx,
	userId: Id<"users">,
	account: Doc<"memberAccounts"> | null,
) {
	return {
		role: await getAssignedAccessRole(ctx, userId),
		connections: account && {
			uioEmail: account.uioEmail,
			google: account.google,
			welcomeSent: account.welcomeSentAt !== undefined,
			slackLinked: account.slackUserId !== undefined,
		},
	};
}

export const getAllInternals = query({
	handler: async (ctx) => {
		const caller = await requireRole(ctx, internalRoles);
		const [isAdmin, own, internals] = await Promise.all([
			userHasRole(ctx, caller._id, adminRoles),
			internalForCaller(ctx, caller._id),
			ctx.db.query("internals").collect(),
		]);

		return await Promise.all(
			internals.map(async (member) => {
				const { _id, userId, termStartsOn, termEndsOn, contact } = member;
				const [position, user, account] = await Promise.all([
					heldPosition(ctx, member),
					ctx.db.get(userId),
					ctx.db
						.query("memberAccounts")
						.withIndex("by_userId", (q) => q.eq("userId", userId))
						.first(),
				]);

				return {
					_id,
					userId,
					position: position.name,
					group: await groupName(ctx, member),
					positionEmail: position.email,
					rank: position.rank,
					termStartsOn,
					termEndsOn,
					pending: false as const,
					contact: contact ?? {},
					fullName: user ? `${user.firstName} ${user.lastName}` : "Ukjent, Error",
					email: account?.workspaceEmail ?? user?.email ?? "Ukjent, Error",
					uioEmail: account?.uioEmail,
					studyProgram: await getStudyProgram(ctx, userId, account?.uioEmail),
					image: user?.image,
					isSelf: _id === own?._id,
					...(isAdmin ? await managementDetails(ctx, userId, account) : {}),
				};
			}),
		);
	},
});

export const getPendingMembers = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);
		const accounts = await ctx.db
			.query("memberAccounts")
			.withIndex("by_stage", (q) => q.eq("stage", "onboarding"))
			.take(MAX_PENDING);
		return await Promise.all(
			accounts.map(async (account) => ({
				_id: account._id,
				pending: true as const,
				position: NO_POSITION,
				group: await groupName(ctx, account),
				contact: (await onboardingContact(ctx, account)).contact ?? {},
				fullName: fullName(await accountName(ctx, account)),
				email: account.workspaceEmail,
				uioEmail: account.uioEmail,
				studyProgram: await getStudyProgram(ctx, undefined, account.uioEmail),
			})),
		);
	},
});
