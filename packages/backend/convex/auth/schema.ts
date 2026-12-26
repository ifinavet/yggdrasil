import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";
import { accessRoles } from "./accessRights";

export const accessSchema = {
	accessRights: defineTable({
		userId: v.id("users"),
		role: accessRoles,
		...softDeleteFields,
	})
		.index("by_userId", ["userId"])
		.index("by_role", ["role"]),
};
