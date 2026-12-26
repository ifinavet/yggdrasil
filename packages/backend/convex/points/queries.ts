import { POINT_LIMIT, totalPoints } from "@workspace/shared/constants";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { adminRoles, requireRole } from "../auth/accessRights";
import { getCurrentUser } from "../auth/currentUser";
import { studentForUser } from "../users/students/helper";
import { POINT_LIFETIME_MS } from "./lifetime";

export async function hasTooManyPoints(ctx: QueryCtx, studentId: Id<"students">) {
	const points = await ctx.db
		.query("points")
		.withIndex("by_studentId_removedAt", (q) =>
			q.eq("studentId", studentId).eq("removedAt", undefined),
		)
		.take(100);

	return totalPoints(points) >= POINT_LIMIT;
}

export const getByStudentId = query({
	args: { id: v.id("students") },
	handler: async (ctx, { id }) => {
		await requireRole(ctx, adminRoles);

		const points = await ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) => q.eq("studentId", id).eq("removedAt", undefined))
			.collect();
		return points;
	},
});

export const getCurrentStudentsPoints = query({
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;

		const student = await studentForUser(ctx, user._id);

		if (!student) return null;

		const points = await ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) =>
				q.eq("studentId", student._id).eq("removedAt", undefined),
			)
			.order("desc")
			.collect();

		return points.map((point) => ({
			...point,
			expiresAt: point._creationTime + POINT_LIFETIME_MS,
		}));
	},
});
