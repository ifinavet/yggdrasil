import { formatSemesterName } from "@workspace/shared/semester/labels";
import { compareSemesters, getOsloDay } from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { type QueryCtx, query } from "../../functions";
import schema from "../../schema";
import { formatFullName } from "../../users/names";
import { semesterTerm } from "../schema";
import {
	buildTermsLink,
	isAcceptingApplications,
	listSemesterDates,
	requireSemester,
} from "./helper";

const MAX_SEMESTERS = 100;

const openSemesterValidator = v.object({
	_id: v.id("semesters"),
	year: v.number(),
	term: semesterTerm,
	applicationDeadline: v.string(),
	termsUrl: v.optional(v.string()),
	dates: v.array(v.string()),
});

async function toOpenSemester(
	ctx: QueryCtx,
	semester: Doc<"semesters"> & { applicationDeadline: string },
) {
	const dates = await listSemesterDates(ctx, semester._id);
	return {
		_id: semester._id,
		year: semester.year,
		term: semester.term,
		applicationDeadline: semester.applicationDeadline,
		...(buildTermsLink(semester) ? { termsUrl: buildTermsLink(semester) } : {}),
		dates: dates.filter((date) => date.closedLabel === undefined).map((date) => date.date),
	};
}

export const listOpenForApplications = query({
	args: {},
	returns: v.array(openSemesterValidator),
	handler: async (ctx) => {
		const today = getOsloDay(Date.now());
		const openSemesters = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.take(MAX_SEMESTERS);
		const acceptingSemesters = openSemesters
			.filter(
				(semester): semester is Doc<"semesters"> & { applicationDeadline: string } =>
					semester.applicationDeadline !== undefined && isAcceptingApplications(semester, today),
			)
			.sort(compareSemesters);
		return Promise.all(acceptingSemesters.map((semester) => toOpenSemester(ctx, semester)));
	},
});

export const list = query({
	args: {},
	returns: v.array(schema.doc("semesters")),
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);

		const semesters = await ctx.db
			.query("semesters")
			.withIndex("by_year_and_term")
			.order("desc")
			.take(MAX_SEMESTERS);
		return semesters
			.filter(({ importKey }) => importKey === undefined)
			.sort((a, b) => compareSemesters(b, a));
	},
});

export const get = query({
	args: { semesterId: v.id("semesters") },
	returns: v.object({
		semester: schema.doc("semesters"),
		dates: v.array(schema.doc("semesterDates")),
		finalizedByName: v.union(v.string(), v.null()),
	}),
	handler: async (ctx, { semesterId }) => {
		await requireRole(ctx, internalRoles);

		const semester = await requireSemester(ctx, semesterId);
		const dates = await listSemesterDates(ctx, semesterId);
		const finalizer = semester.planFinalizedBy ? await ctx.db.get(semester.planFinalizedBy) : null;

		return {
			semester,
			dates,
			finalizedByName: finalizer ? formatFullName(finalizer) : null,
		};
	},
});

export const terms = query({
	args: { semesterId: v.id("semesters") },
	returns: v.union(v.object({ name: v.string(), url: v.string() }), v.null()),
	handler: async (ctx, { semesterId }) => {
		const semester = await ctx.db.get(semesterId);
		if (!semester?.termsFileId) return null;
		const url = await ctx.storage.getUrl(semester.termsFileId);
		return url ? { name: formatSemesterName(semester.term, semester.year), url } : null;
	},
});
