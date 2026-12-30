import type { GuideKey } from "@workspace/shared/guides";
import type { Id } from "../../_generated/dataModel";
import { getCurrentUser } from "../../auth/currentUser";
import { type QueryCtx, query } from "../../functions";
import { guideKey } from "./schema";

export function findSeenSteps(ctx: QueryCtx, userId: Id<"users">, guide: GuideKey) {
	return ctx.db
		.query("seenGuideSteps")
		.withIndex("by_userId_and_guide", (q) => q.eq("userId", userId).eq("guide", guide))
		.unique();
}

export const listSeenSteps = query({
	args: { guide: guideKey },
	handler: async (ctx, { guide }) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;
		const doc = await findSeenSteps(ctx, user._id, guide);
		return doc?.steps ?? [];
	},
});

export { listSeenSteps as seen };
