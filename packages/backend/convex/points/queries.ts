import { POINT_LIMIT, totalPoints } from "@workspace/shared/constants";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { type QueryCtx, query } from "../_generated/server";
import { adminRoles, requireRole } from "../auth/accessRights";
import { getCurrentUser } from "../users/clerk/queries";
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

/**
 * Fetches the active points records for a student.
 *
 * @param {Id<"students">} id - The id of the student to inspect.
 *
 * @returns {Doc<"points">[]} - The points records for the student.
 */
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

/**
 * Fetches the active points records for the current student.
 *
 * @returns {Doc<"points">[] | null} - The points records, or null when the user has no user record or student profile.
 */
export const getCurrentStudentsPoints = query({
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;

		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first();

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
