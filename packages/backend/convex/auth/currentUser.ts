import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../functions";
import { isLocalDevelopment, localIdentity } from "./local";

type AuthCtx = QueryCtx | MutationCtx;

export async function getCurrentUserOrThrow(ctx: AuthCtx) {
	const user = await getCurrentUser(ctx);
	if (!user) throw new ConvexError("Unauthorized: Du må være innlogget for å gjøre dette.");
	return user;
}

export async function getCurrentUser(ctx: AuthCtx) {
	const identity = await getIdentity(ctx);
	if (identity === null) {
		return null;
	}
	return await findUserByExternalId(ctx, identity.subject);
}

export async function findUserByExternalId(ctx: AuthCtx, externalId: string) {
	return await ctx.db
		.query("users")
		.withIndex("by_ExternalId", (q) => q.eq("externalId", externalId))
		.unique();
}

export async function getIdentity(ctx: AuthCtx) {
	const identity = await ctx.auth.getUserIdentity();
	if (identity) return identity;
	return isLocalDevelopment() ? localIdentity : null;
}
