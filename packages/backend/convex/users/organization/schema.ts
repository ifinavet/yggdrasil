import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../../deletions/fields";

export const organizationSchema = {
	internals: defineTable({
		userId: v.id("users"),
		position: v.string(),
		group: v.string(),
		positionEmail: v.optional(v.string()),
		rank: v.optional(v.number()),
		semesterPlanAccess: v.optional(v.boolean()),
		...softDeleteFields,
	})
		.index("by_position", ["position"])
		.index("by_userId", ["userId"])
		.index("by_group", ["group"]),

	internalGroups: defineTable({
		name: v.string(),
		description: v.string(),
		leader: v.optional(v.id("users")),
		...softDeleteFields,
	}).index("by_name", ["name"]),
};
