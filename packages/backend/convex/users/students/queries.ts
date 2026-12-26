import { nextStudy, totalPoints } from "@workspace/shared/constants";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { query } from "../../_generated/server";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { getCurrentUser, getCurrentUserOrThrow } from "../clerk/queries";

export const getAllPaged = query({
	args: {
		search: v.optional(v.string()),
		paginationOpts: paginationOptsValidator,
	},
	handler: async (ctx, { search, paginationOpts }) => {
		await requireRole(ctx, adminRoles);

		const students = await (search && search.length > 0
			? ctx.db
					.query("students")
					.withSearchIndex("search_name", (q) => q.search("name", search))
					.paginate(paginationOpts)
			: ctx.db.query("students").paginate(paginationOpts));

		const studentsWithLockedStatus = await Promise.all(
			students.page.map(async (student) => {
				const user = await ctx.db.get(student.userId);
				const userLocked = user?.locked ? "Låst" : "Aktiv";

				return {
					...student,
					status: user ? userLocked : "Ikke registrert",
				};
			}),
		);

		return {
			...students,
			page: studentsWithLockedStatus,
		};
	},
});

export const getAllWithPoints = query({
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);

		const points = await ctx.db
			.query("points")
			.withIndex("by_removedAt", (q) => q.eq("removedAt", undefined))
			.collect();
		const students = new Map<Id<"students">, Doc<"points">[]>();

		for (const point of points) {
			if (!students.has(point.studentId)) {
				students.set(point.studentId, []);
			}
			students.get(point.studentId)?.push(point);
		}

		const studentsWithPoints: {
			id: Id<"students">;
			name: string;
			points: number;
		}[] = [];

		for (const [studentId, points] of students.entries()) {
			const student = await ctx.db.get(studentId);
			if (!student) {
				throw new ConvexError("Fant ikke studenten.");
			}

			studentsWithPoints.push({
				id: student._id,
				name: student.name,
				points: totalPoints(points),
			});
		}

		studentsWithPoints.sort((a, b) => b.points - a.points);
		return studentsWithPoints;
	},
});

export const getCurrent = query({
	args: { allowMissing: v.optional(v.boolean()) },
	handler: async (ctx, { allowMissing }) => {
		const user = await getCurrentUserOrThrow(ctx);
		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first();
		if (!student && !allowMissing)
			throw new ConvexError("Fant ingen studentprofil for brukeren din.");
		return student ? { ...student, ...user } : null;
	},
});

export const getById = query({
	args: { id: v.id("students") },
	handler: async (ctx, { id }) => {
		await requireRole(ctx, adminRoles);

		const student = await ctx.db.get(id);
		if (!student) {
			throw new ConvexError(`Studenten med ID ${id} ble ikke funnet.`);
		}
		const user = await ctx.db.get(student.userId);
		if (!user) {
			throw new ConvexError("Fant ikke brukeren som hører til studenten.");
		}

		return {
			id: student._id,
			userId: student.userId,
			email: user.email,
			firstName: user.firstName,
			lastName: user.lastName,
			studyProgram: student.studyProgram,
			year: student.year,
			degree: student.degree,
		};
	},
});

export const graduatedProfile = query({
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;

		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first();

		if (student?.graduatedAt === undefined) return null;
		return nextStudy(student);
	},
});

export const missingProfile = query({
	args: {},
	handler: async (ctx) => {
		const user = await getCurrentUser(ctx);
		if (!user) return null;

		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first();

		if (student) return null;
		return { externalId: user.externalId, name: `${user.firstName} ${user.lastName}`.trim() };
	},
});
