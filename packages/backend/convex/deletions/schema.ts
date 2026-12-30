import { defineTable } from "convex/server";
import { v } from "convex/values";
import { buildLiteralUnion } from "../lib/validators";
import { DELETION_KINDS, NEVER_HARD_DELETED } from "./tables";

export const detachedApplication = v.object({
	id: v.id("companyApplications"),
	hadPendingInvoice: v.boolean(),
	planFinalizedAt: v.optional(v.number()),
	planFinalizedBy: v.optional(v.id("users")),
});

export const deletionsSchema = {
	deletions: defineTable({
		kind: buildLiteralUnion(DELETION_KINDS),
		actor: v.id("users"),
		deletedAt: v.number(),
		undoUntil: v.number(),
		rows: v.array(v.object({ table: buildLiteralUnion(NEVER_HARD_DELETED), id: v.string() })),
		detachedApplication: v.optional(detachedApplication),
		consequencesJob: v.optional(v.id("_scheduled_functions")),
		undoneAt: v.optional(v.number()),
	})
		.index("by_actor_and_deletedAt", ["actor", "deletedAt"])
		.index("by_kind_and_undoneAt_and_deletedAt", ["kind", "undoneAt", "deletedAt"]),
};
