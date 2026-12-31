import { POINT_LIMIT, sumPoints } from "@workspace/shared/constants";
import { v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { getCurrentUser } from "../auth/currentUser";
import { withDeleted } from "../deletions/database";
import { type QueryCtx, query } from "../functions";
import { findStudentByUser } from "../users/students/helper";
import { POINT_LIFETIME_MS } from "./lifetime";

export const listActivePoints = (ctx: QueryCtx, studentId: Id<"students">) =>
	ctx.db
		.query("points")
		.withIndex("by_studentId_removedAt", (q) =>
			q.eq("studentId", studentId).eq("removedAt", undefined),
		)
		.take(100);

export async function hasTooManyPoints(ctx: QueryCtx, studentId: Id<"students">) {
	return sumPoints(await listActivePoints(ctx, studentId)) >= POINT_LIMIT;
}

export const getByStudentId = query({
	args: { id: v.id("students") },
	handler: async (ctx, { id }) => {
		await requireRole(ctx, adminRoles);

		const points = await ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) => q.eq("studentId", id).eq("removedAt", undefined))
			.collect();
		return await Promise.all(
			points.map(async (point) => {
				const registration =
					point.registrationId && (await withDeleted(ctx).get(point.registrationId));
				const event = registration && (await ctx.db.get(registration.eventId));
				return { ...point, eventId: event?._id };
			}),
		);
	},
});

export const getCurrentStudentsPoints = query({
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;

		const student = await findStudentByUser(ctx, user._id);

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
