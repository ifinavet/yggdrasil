import { v } from "convex/values";
import { pick } from "convex-helpers";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { type MutationCtx, mutation, type QueryCtx } from "../functions";
import { migrations } from "../migrations";
import { hasName } from "../users/names";

type Account = Doc<"memberAccounts">;

export async function accountName(
	ctx: QueryCtx,
	{ userId, firstName = "", lastName = "" }: Account,
): Promise<Pick<Doc<"users">, "firstName" | "lastName">> {
	const user = userId ? await ctx.db.get(userId) : null;
	return user ? pick(user, ["firstName", "lastName"]) : { firstName, lastName };
}

export const linkedTo = (userId: Id<"users">) => ({
	userId,
	firstName: undefined,
	lastName: undefined,
});

export async function fillUserName(
	db: MutationCtx["db"],
	userId: Id<"users">,
	{ firstName, lastName }: Account,
): Promise<void> {
	const user = await db.get(userId);
	if (user && !hasName(user) && firstName) {
		await db.patch(userId, { firstName, lastName: lastName ?? "" });
	}
}

export const dropLinkedNames = migrations.define({
	table: "memberAccounts",
	migrateOne: async (ctx, account) => {
		const { userId } = account;
		if (!userId || !(await ctx.db.get(userId))) return;
		await fillUserName(ctx.db, userId, account);
		return linkedTo(userId);
	},
});

export const dropAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runOne(ctx, internal.iam.names.dropLinkedNames);
		return null;
	},
});
