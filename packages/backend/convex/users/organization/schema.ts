import { MEMBER_FIELDS } from "@workspace/shared/organization/history";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../../deletions/fields";
import { literalUnion } from "../../lib/validators";

export const contactFields = {
	contact: v.optional(
		v.object({
			phone: v.optional(v.string()),
			birthDate: v.optional(v.string()),
			privateEmail: v.optional(v.string()),
			cardNumber: v.optional(v.string()),
		}),
	),
	contactHistory: v.optional(
		v.array(
			v.object({
				field: literalUnion(MEMBER_FIELDS),
				before: v.optional(v.string()),
				after: v.optional(v.string()),
				changedBy: v.optional(v.id("users")),
				changedAt: v.number(),
			}),
		),
	),
};

export const membershipFields = {
	groupId: v.optional(v.id("internalGroups")),
};

export const organizationSchema = {
	internals: defineTable({
		userId: v.id("users"),
		position: v.optional(v.string()),
		positionId: v.optional(v.id("boardPositions")),
		...membershipFields,
		positionEmail: v.optional(v.string()),
		rank: v.optional(v.number()),
		termStartsOn: v.optional(v.string()),
		termEndsOn: v.optional(v.string()),
		semesterPlanAccess: v.optional(v.boolean()),
		...contactFields,
		contactSkippedAt: v.optional(v.number()),
		...softDeleteFields,
	})
		.index("by_position", ["position"])
		.index("by_positionId", ["positionId"])
		.index("by_userId", ["userId"])
		.index("by_groupId", ["groupId"])
		.index("by_termEndsOn", ["termEndsOn"])
		.index("by_deletedAt", ["deletedAt"]),

	boardPositions: defineTable({
		name: v.string(),
		email: v.optional(v.string()),
		rank: v.number(),
		...softDeleteFields,
	})
		.index("by_name", ["name"])
		.index("by_rank", ["rank"]),

	internalGroups: defineTable({
		name: v.string(),
		description: v.string(),
		leader: v.optional(v.id("users")),
		...softDeleteFields,
	}).index("by_name", ["name"]),
};
