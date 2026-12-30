import { pick } from "convex-helpers";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { hasName } from "../users/names";

type Account = Doc<"memberAccounts">;

export async function findAccountName(
	ctx: QueryCtx,
	{ userId, firstName = "", lastName = "" }: Account,
): Promise<Pick<Doc<"users">, "firstName" | "lastName">> {
	const user = userId ? await ctx.db.get(userId) : null;
	return user ? pick(user, ["firstName", "lastName"]) : { firstName, lastName };
}

export const createUserLink = (userId: Id<"users">) => ({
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
