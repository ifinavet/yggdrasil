import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import type { MutationCtx, QueryCtx } from "../functions";

const MAX_RECENT_CONVERSATIONS = 10;
const MAX_RECENT_TURNS = 5;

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

export async function listRecentTurns(ctx: QueryCtx, userId: Id<"users">) {
	const conversations = await ctx.db
		.query("assistantConversations")
		.withIndex("by_userId_and_updatedAt", (q) => q.eq("userId", userId))
		.order("desc")
		.take(MAX_RECENT_CONVERSATIONS);
	const turns = await Promise.all(
		conversations.map(({ _id }) =>
			ctx.db
				.query("assistantTurns")
				.withIndex("by_conversationId", (q) => q.eq("conversationId", _id))
				.order("desc")
				.take(MAX_RECENT_TURNS),
		),
	);
	return turns.flat();
}
