import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";

export const PENDING_NAME = "Pending...";

export const fullName = ({ firstName, lastName }: Pick<Doc<"users">, "firstName" | "lastName">) =>
	`${firstName.trim()} ${lastName.trim()}`.trim();

export async function nameAccount(ctx: MutationCtx, user: Doc<"users">): Promise<void> {
	if (!fullName(user)) return;
	const account = await ctx.db
		.query("memberAccounts")
		.withIndex("by_userId", (q) => q.eq("userId", user._id))
		.first();
	const { firstName, lastName } = user;
	if (account && (account.firstName !== firstName || account.lastName !== lastName)) {
		await ctx.db.patch(account._id, { firstName, lastName });
	}
}
