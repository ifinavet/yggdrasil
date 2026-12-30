import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import type { MutationCtx, QueryCtx } from "../functions";

export async function findOwnConversation(
	ctx: QueryCtx | MutationCtx,
	id: Id<"assistantConversations">,
) {
	const { _id: userId } = await requireRole(ctx, internalRoles);
	const conversation = await ctx.db.get(id);
	return conversation?.userId === userId ? conversation : null;
}

export async function requireOwnConversation(
	ctx: QueryCtx | MutationCtx,
	id: Id<"assistantConversations">,
) {
	const conversation = await findOwnConversation(ctx, id);
	if (!conversation) throw new ConvexError("Samtalen er slettet. Start en ny samtale.");
	return conversation;
}

export const getTurns = (ctx: QueryCtx | MutationCtx, id: Id<"assistantConversations">) =>
	ctx.db
		.query("assistantTurns")
		.withIndex("by_conversationId", (q) => q.eq("conversationId", id))
		.collect();
