import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { hideDeletedFromWriter } from "../deletions/database";
import { type MutationCtx, mutation } from "../functions";
import { migrations } from "../migrations";
import { studentForUser } from "./students/helper";

export const fullName = ({ firstName, lastName }: Pick<Doc<"users">, "firstName" | "lastName">) =>
	`${firstName.trim()} ${lastName.trim()}`.trim();

export async function copyName(ctx: MutationCtx, user: Doc<"users">): Promise<void> {
	const name = fullName(user);
	if (!name) return;

	const [student, account] = await Promise.all([
		studentForUser(ctx, user._id),
		ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first(),
	]);
	if (student && student.name !== name) await ctx.db.patch(student._id, { name });
	const { firstName, lastName } = user;
	if (account && (account.firstName !== firstName || account.lastName !== lastName)) {
		await ctx.db.patch(account._id, { firstName, lastName });
	}
}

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
