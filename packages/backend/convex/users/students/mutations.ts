import {
	DEGREE_YEARS,
	DEGREES,
	type StudentProfile,
	studentProfileIssue,
} from "@workspace/shared/constants";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalMutation, mutation } from "../../_generated/server";
import { adminRoles, userHasRole } from "../../auth/accessRights";
import { getIdentity } from "../../auth/currentUser";
import { getCurrentUserOrThrow } from "../clerk/queries";
import { studentDegree } from "./schema";

function assertValidProfile(profile: StudentProfile) {
	const issue = studentProfileIssue(profile);
	if (issue) throw new ConvexError(issue.message);
}

export const createByExternalId = mutation({
	args: {
		externalId: v.string(),
		degree: studentDegree,
		year: v.number(),
		studyProgram: v.string(),
		name: v.string(),
	},
	handler: async (ctx, { externalId, degree, year, studyProgram, name }) => {
		assertValidProfile({ studyProgram: studyProgram.trim(), degree, year });
		const identity = await getIdentity(ctx);
		if (identity === null) {
			throw new ConvexError("Unauthorized: Du må være innlogget for å gjøre dette.");
		}
		if (identity.subject !== externalId) {
			throw new ConvexError("Unauthorized: externalId stemmer ikke med innlogget bruker.");
		}

		const userId = await ctx.runMutation(internal.users.clerk.mutations.createIfNotExists, {
			externalId,
			firstName: identity?.givenName?.trimEnd() ?? "Pending...",
			lastName: identity?.familyName?.trimEnd() ?? "Pending...",
			email: identity?.email ?? "Pending...",
			image: identity?.profileUrl ?? "Pending...",
		});

		const studentFields = {
			degree,
			year,
			studyProgram: studyProgram.trim(),
			name: name.trim(),
			graduatedAt: undefined,
		};

		const existingStudent = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.first();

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

		const student = await ctx.db
			.query("students")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.first();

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
		const isAdmin = await userHasRole(ctx, user._id, adminRoles);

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
			const { last } = DEGREE_YEARS[student.degree];
			const graduates = student.degree !== DEGREES.phd && student.year >= last;
			await ctx.db.patch(
				student._id,
				graduates ? { graduatedAt: now } : { year: Math.min(student.year + 1, last) },
			);
		}
	},
});
