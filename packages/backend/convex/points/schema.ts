import { POINT_REMOVAL_REASONS } from "@workspace/shared/constants";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { buildLiteralUnion } from "../lib/validators";

export const pointRemovalReasonValidator = buildLiteralUnion(POINT_REMOVAL_REASONS);

export const pointsSchema = {
	points: defineTable({
		studentId: v.id("students"),
		reason: v.string(),
		severity: v.number(),
		registrationId: v.optional(v.id("registrations")),
		removedAt: v.optional(v.number()),
		removedBy: v.optional(v.id("users")),
		removalReason: v.optional(pointRemovalReasonValidator),
	})
		.index("by_studentId_removedAt", ["studentId", "removedAt"])
		.index("by_registrationId_removedAt", ["registrationId", "removedAt"])
		.index("by_removedAt", ["removedAt"]),
};
