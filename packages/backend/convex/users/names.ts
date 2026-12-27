import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { type MutationCtx, mutation } from "../functions";
import { studentForUser } from "./students/helper";

const MAX_ROWS = 4000;

export const fullName = ({ firstName, lastName }: Pick<Doc<"users">, "firstName" | "lastName">) =>
	`${firstName.trim()} ${lastName.trim()}`.trim();

export async function copyName(ctx: MutationCtx, user: Doc<"users">): Promise<number> {
	const name = fullName(user);
	if (!name) return 0;

	const [student, account] = await Promise.all([
		studentForUser(ctx, user._id),
		ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first(),
	]);
	let copied = 0;
	if (student && student.name !== name) {
		await ctx.db.patch(student._id, { name });
		copied++;
	}
	const { firstName, lastName } = user;
	if (account && (account.firstName !== firstName || account.lastName !== lastName)) {
		await ctx.db.patch(account._id, { firstName, lastName });
		copied++;
	}
	return copied;
}

export const copyAll = mutation({
	args: {},
	returns: v.object({ copied: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const [students, accounts] = await Promise.all([
			ctx.db.query("students").take(MAX_ROWS),
			ctx.db.query("memberAccounts").take(MAX_ROWS),
		]);
		const userIds = new Set([...students, ...accounts].flatMap(({ userId }) => userId ?? []));
		let copied = 0;
		for (const userId of userIds) {
			const user = await ctx.db.get(userId);
			if (user) copied += await copyName(ctx, user);
		}
		return { copied };
	},
});
