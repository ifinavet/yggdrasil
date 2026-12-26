import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isLocalDevelopment, localIdentity } from "./local";

type AuthCtx = QueryCtx | MutationCtx;

export async function getCurrentUserOrThrow(ctx: AuthCtx) {
	const userRecord = await getCurrentUser(ctx);
	if (!userRecord) throw new ConvexError("Unauthorized: Du må være innlogget for å gjøre dette.");
	return userRecord;
}

export async function getCurrentUser(ctx: AuthCtx) {
	const identity = await getIdentity(ctx);
	if (identity === null) {
		return null;
	}
	return await userByExternalId(ctx, identity.subject);
}

export async function userByExternalId(ctx: AuthCtx, externalId: string) {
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
