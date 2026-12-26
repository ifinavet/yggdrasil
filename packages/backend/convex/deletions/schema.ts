import { defineTable } from "convex/server";
import { v } from "convex/values";
import { literalUnion } from "../lib/validators";
import { DELETION_KINDS, NEVER_HARD_DELETED } from "./tables";

export const deletionsSchema = {
	deletions: defineTable({
		kind: literalUnion(DELETION_KINDS),
		actor: v.id("users"),
		deletedAt: v.number(),
		undoUntil: v.number(),
		rows: v.array(v.object({ table: literalUnion(NEVER_HARD_DELETED), id: v.string() })),
		consequencesJob: v.optional(v.id("_scheduled_functions")),
		undoneAt: v.optional(v.number()),
	}).index("by_actor_and_deletedAt", ["actor", "deletedAt"]),
};
