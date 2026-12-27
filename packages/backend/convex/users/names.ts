import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { hideDeletedFromWriter } from "../deletions/database";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { migrations } from "../migrations";
import { studentForUser } from "./students/helper";

export const fullName = ({ firstName, lastName }: Pick<Doc<"users">, "firstName" | "lastName">) =>
	`${firstName.trim()} ${lastName.trim()}`.trim();

async function outdatedCopies(ctx: QueryCtx, user: Doc<"users">) {
	const name = fullName(user);
	if (!name) return { student: null, account: null };

	const [student, account] = await Promise.all([
		studentForUser(ctx, user._id),
		ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first(),
	]);
	return {
		student: student?.name === name ? null : student,
		account:
			account?.firstName === user.firstName && account.lastName === user.lastName ? null : account,
	};
}

export async function copyName(ctx: MutationCtx, user: Doc<"users">): Promise<void> {
	const { student, account } = await outdatedCopies(ctx, user);
	if (student) await ctx.db.patch(student._id, { name: fullName(user) });
	if (account) {
		await ctx.db.patch(account._id, { firstName: user.firstName, lastName: user.lastName });
	}
}

export const listOutdated = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		await requireRole(ctx, superAdminRoles);
		const users = await ctx.db.query("users").paginate(paginationOpts);
		const copies = await Promise.all(
			users.page.map(async (user) => {
				const { student, account } = await outdatedCopies(ctx, user);
				return {
					student: student && { id: student._id, name: student.name },
					account: account && { id: account._id, name: fullName(account) },
				};
			}),
		);
		return { ...users, page: copies.filter(({ student, account }) => student || account) };
	},
});

export const copyNames = migrations.define({
	table: "users",
	migrateOne: async (ctx, user) => {
		await copyName({ ...ctx, db: hideDeletedFromWriter(ctx.db) }, user);
	},
});

export const copyAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runOne(ctx, internal.users.names.copyNames);
		return null;
	},
});
