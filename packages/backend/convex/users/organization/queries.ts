import { BOARD_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { ConvexError, v } from "convex/values";
import { query } from "../../_generated/server";
import { adminRoles, internalRoles, requireRole } from "../../auth/accessRights";

/**
 * Fetches the public contact details of a board member by position.
 *
 * @param {string} position - The board position to look up.
 *
 * @throws - An error if the linked user cannot be found.
 * @returns {{ position: string, positionEmail: string | undefined, firstName: string, lastName: string, email: string, image: string } | null} - The contact details, or null when not found.
 */
export const getBoardMemberByPosition = query({
	args: {
		position: v.string(),
	},
	handler: async (ctx, { position }) => {
		const member = await ctx.db
			.query("internals")
			.withIndex("by_position", (q) => q.eq("position", position))
			.first();

		if (!member) {
			return null;
		}

		const user = await ctx.db.get(member.userId);
		if (!user) {
			throw new Error(`User not found for board member with ID: ${member._id}`);
		}

		return {
			position: member.position,
			positionEmail: member.positionEmail,
			firstName: user.firstName,
			lastName: user.lastName,
			email: user.email,
			image: user.image,
		};
	},
});

/**
 * Fetches all board members ordered by rank.
 *
 * @returns {Array<Pick<Doc<"internals">, "_id" | "userId" | "position" | "group" | "positionEmail" | "rank"> & { fullName: string, email: string, image: string | undefined }>} - The board member list.
 */
export const getTheBoard = query({
	handler: async (ctx) => {
		const members = await ctx.db
			.query("internals")
			.filter((q) => q.neq(q.field("position"), "Intern"))
			.collect();

		const boardMembers = await Promise.all(
			members.map(async (member) => {
				const user = await ctx.db.get(member.userId);
				return {
					_id: member._id,
					userId: member.userId,
					position: member.position,
					group: member.group,
					positionEmail: member.positionEmail,
					rank: member.rank,
					fullName: (user && `${user.firstName} ${user.lastName}`) ?? "Styremedlem",
					email: user?.email ?? BOARD_CONTACT_EMAIL,
					image: user?.image,
				};
			}),
		);

		// Sort board members by rank, if defined
		boardMembers.sort((a, b) => {
			if (a.rank !== undefined && b.rank !== undefined) {
				return a.rank - b.rank;
			}

			if (a.rank !== undefined && b.rank === undefined) {
				return -1;
			}

			if (a.rank === undefined && b.rank !== undefined) {
				return 1;
			}

			return 0;
		});

		return boardMembers;
	},
});

/**
 * Fetches an internal member by id with user and access-right details.
 *
 * @param {Id<"internals">} id - The id of the internal record to fetch.
 *
 * @throws - An error if the internal record or linked user cannot be found.
 * @returns {Doc<"internals"> & { fullName: string, email: string, image: string, accessRights: string | undefined }} - The resolved internal member payload.
 */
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
			fullName: `${user.firstName} ${user.lastName}`,
			email: user.email,
			image: user.image,
			accessRights: rights?.role,
		};
	},
});

/**
 * Fetches all internal members with resolved names.
 *
 * @returns {Array<Doc<"internals"> & { fullName: string }>} - All internal member records with display names.
 */
export const getAll = query({
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);

		const internals = await ctx.db.query("internals").collect();

		return await Promise.all(
			internals.map(async (internal) => {
				const user = await ctx.db.get(internal.userId);
				if (!user)
					return {
						...internal,
						fullName: "Ukjent, Error",
					};

				return {
					...internal,
					fullName: `${user.firstName} ${user.lastName}`,
				};
			}),
		);
	},
});

/**
 * Fetches all internal members that currently have the `Intern` position.
 *
 * @returns {Array<Doc<"internals"> & { fullName: string, email: string, image: string | null | undefined, role: string | undefined }>} - The internal members with user and role data.
 */
export const getAllInternals = query({
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);

		const internals = await ctx.db
			.query("internals")
			.withIndex("by_position", (q) => q.eq("position", "Intern"))
			.collect();

		return await Promise.all(
			internals.map(async (internal) => {
				const user = await ctx.db.get(internal.userId);

				const rights = await ctx.db
					.query("accessRights")
					.withIndex("by_userId", (q) => q.eq("userId", internal.userId))
					.first();

				const account = await ctx.db
					.query("memberAccounts")
					.withIndex("by_userId", (q) => q.eq("userId", internal.userId))
					.first();
				const connections = account && {
					uioEmail: account.uioEmail,
					google: account.google,
					welcomeSent: account.welcomeSentAt !== undefined,
					slackLinked: account.slackUserId !== undefined,
				};

				if (!user)
					return {
						...internal,
						fullName: "Ukjent, Error",
						email: "Ukjent, Error",
						image: null,
						role: rights?.role,
						connections,
					};

				return {
					...internal,
					fullName: `${user.firstName} ${user.lastName}`,
					email: user.email,
					image: user.image,
					role: rights?.role,
					connections,
				};
			}),
		);
	},
});
