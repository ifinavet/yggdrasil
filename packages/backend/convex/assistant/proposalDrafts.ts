import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, type MutationCtx } from "../functions";
import type { Card } from "./actions/define";
import type { ActionRequest } from "./proposals";
import { actionInput } from "./schema";

async function buildActionCard(
	ctx: MutationCtx,
	request: ActionRequest & { isChannel?: boolean },
): Promise<Card | string> {
	try {
		await ctx.runMutation(internal.assistant.proposals.rehearse, request);
	} catch (error) {
		if (!(error instanceof ConvexError)) throw error;
		return error.data?.card ?? String(error.data);
	}
	throw new Error("A rehearsal must never be saved");
}

export const propose = internalMutation({
	args: { action: v.string(), input: actionInput, isChannel: v.optional(v.boolean()) },
	returns: v.union(
		v.object({ proposalId: v.id("assistantProposals") }),
		v.object({ problem: v.string() }),
	),
	handler: async (ctx, { isChannel, ...request }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const card = await buildActionCard(ctx, { ...request, isChannel });
		if (typeof card === "string") return { problem: card };
		return {
			proposalId: await ctx.db.insert("assistantProposals", {
				userId,
				...request,
				card,
				isAttached: false,
				status: "open",
			}),
		};
	},
});
