import {
	DEGREE_YEARS,
	DEGREES,
	findStudentProfileIssue,
	type StudentProfile,
} from "@workspace/shared/constants";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import { adminRoles, hasUserRole } from "../../auth/accessRights";
import { getCurrentUserOrThrow, getIdentity } from "../../auth/currentUser";
import { internalMutation, mutation } from "../../functions";
import { PENDING_NAME } from "../names";
import { findStudentByUser } from "./helper";
import { studentDegree } from "./schema";

function assertValidProfile(profile: StudentProfile) {
	const issue = findStudentProfileIssue(profile);
	if (issue) throw new ConvexError(issue.message);
}

export const createByExternalId = mutation({
	args: {
		externalId: v.string(),
		degree: studentDegree,
		year: v.number(),
		studyProgram: v.string(),
		name: v.optional(v.string()),
	},
	handler: async (ctx, { externalId, degree, year, studyProgram }) => {
		assertValidProfile({ studyProgram: studyProgram.trim(), degree, year });
		const identity = await getIdentity(ctx);
		if (identity === null) {
			throw new ConvexError("Unauthorized: Du må være innlogget for å gjøre dette.");
		}
		if (identity.subject !== externalId) {
			throw new ConvexError("Unauthorized: externalId stemmer ikke med innlogget bruker.");
		}

		const userId = await ctx.runMutation(internal.users.clerk.mutations.createMissingUser, {
			externalId,
			firstName: identity?.givenName?.trimEnd() ?? PENDING_NAME,
			lastName: identity?.familyName?.trimEnd() ?? PENDING_NAME,
			email: identity?.email ?? "Pending...",
			image: identity?.profileUrl ?? "Pending...",
		});

		const studentFields = {
			degree,
			year,
			studyProgram: studyProgram.trim(),
			graduatedAt: undefined,
		};

		const existingStudent = await findStudentByUser(ctx, userId);

		if (existingStudent) {
			await ctx.db.patch(existingStudent._id, studentFields);
			return;
		}

		await ctx.db.insert("students", { userId, ...studentFields });
	},
});

export const updateCurrent = mutation({
	args: {
		year: v.number(),
		studyProgram: v.string(),
		degree: studentDegree,
	},
	handler: async (ctx, { year, studyProgram, degree }) => {
		assertValidProfile({ studyProgram, degree, year });
		const user = await getCurrentUserOrThrow(ctx);

		const student = await findStudentByUser(ctx, user._id);

		if (!student) {
			throw new ConvexError("Fant ingen studentprofil for brukeren din.");
		}

		await ctx.db.patch(student._id, {
			year,
			studyProgram,
			degree,
			graduatedAt: undefined,
		});
	},
});

export const update = mutation({
	args: {
		id: v.id("students"),
		year: v.number(),
		studyProgram: v.string(),
		degree: studentDegree,
	},
	handler: async (ctx, { id, year, studyProgram, degree }) => {
		assertValidProfile({ studyProgram, degree, year });
		const user = await getCurrentUserOrThrow(ctx);

		const student = await ctx.db.get(id);
		if (!student) {
			throw new ConvexError(`Studenten med ID ${id} ble ikke funnet.`);
		}

		const isOwner = student.userId === user._id;
		const isAdmin = await hasUserRole(ctx, user._id, adminRoles);

		if (!isOwner && !isAdmin) {
			throw new ConvexError("Unauthorized: Du kan kun oppdatere din egen studentprofil.");
		}

		await ctx.db.patch(id, {
			year,
			studyProgram,
			degree,
			graduatedAt: undefined,
		});
	},
});

export const updateYear = internalMutation({
	handler: async (ctx) => {
		const now = Date.now();
		for await (const student of ctx.db.query("students")) {
			if (student.graduatedAt !== undefined) continue;
			const { last: lastYear } = DEGREE_YEARS[student.degree];
			const isGraduating = student.degree !== DEGREES.phd && student.year >= lastYear;
			await ctx.db.patch(
				student._id,
				isGraduating ? { graduatedAt: now } : { year: Math.min(student.year + 1, lastYear) },
			);
		}
	},
});
