import { v } from "convex/values";
import { hasUserRole, internalRoles } from "../../auth/accessRights";
import { internalQuery } from "../../functions";
import { findAccountByEmail, findUsersByEmail } from "../../iam/accounts";

export const findExternalId = internalQuery({
	args: { email: v.string() },
	returns: v.union(v.null(), v.string()),
	handler: async (ctx, { email }) => {
		const account = await findAccountByEmail(ctx, email);
		const accountUser =
			account?.stage === "active" && account.userId ? await ctx.db.get(account.userId) : null;
		const users = [accountUser, ...(await findUsersByEmail(ctx, [email]))].filter(
			(user) => user !== null,
		);
		if (users.some(({ locked }) => locked)) return null;
		for (const { _id, externalId } of users)
			if (await hasUserRole(ctx, _id, internalRoles)) return externalId;
		return null;
	},
});
