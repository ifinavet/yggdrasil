import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalMutation, type MutationCtx } from "../functions";
import { createDraft, type DraftInput } from "../mail/drafts";
import type { Card } from "./actions/define";
import type { ActionRequest } from "./proposals";
import { actionInput } from "./schema";

async function buildActionCard(
	ctx: MutationCtx,
	request: ActionRequest & { isChannel?: boolean },
): Promise<{ card: Card; email?: DraftInput } | string> {
	try {
		await ctx.runMutation(internal.assistant.proposals.rehearse, request);
	} catch (error) {
		if (!(error instanceof ConvexError)) throw error;
		return error.data?.card ? error.data : String(error.data);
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
		const rehearsal = await buildActionCard(ctx, { ...request, isChannel });
		if (typeof rehearsal === "string") return { problem: rehearsal };
		const { card, email } = rehearsal;
		return {
			proposalId: await ctx.db.insert("assistantProposals", {
				userId,
				...request,
				card,
				draftId: email && (await createDraft(ctx, email)),
				isAttached: false,
				status: "open",
			}),
		};
	},
});
