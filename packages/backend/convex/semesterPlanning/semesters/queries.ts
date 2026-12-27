import { semesterName } from "@workspace/shared/semester/labels";
import {
	compareSemesters,
	eventSemesterRange,
	getEventSemester,
	hasSemesterEnded,
	osloToday,
	type SemesterRef,
	TERM_BY_SEMESTER,
} from "@workspace/shared/time";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { type QueryCtx, query } from "../../functions";
import schema from "../../schema";
import { semesterTerm } from "../schema";
import { acceptsApplications, listSemesterDates, requireSemester, termsLink } from "./helper";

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
		...(termsLink(semester) ? { termsUrl: termsLink(semester) } : {}),
		dates: dates.filter((date) => date.closedLabel === undefined).map((date) => date.date),
	};
}

export const listOpenForApplications = query({
	args: {},
	returns: v.array(openSemesterValidator),
	handler: async (ctx) => {
		const today = osloToday(Date.now());
		const open = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.take(MAX_SEMESTERS);
		const accepting = open
			.filter(
				(semester): semester is Doc<"semesters"> & { applicationDeadline: string } =>
					semester.applicationDeadline !== undefined && acceptsApplications(semester, today),
			)
			.sort(compareSemesters);
		return Promise.all(accepting.map((semester) => toOpenSemester(ctx, semester)));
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
		return semesters.sort((a, b) => compareSemesters(b, a));
	},
});

export const listPast = query({
	args: {},
	returns: v.array(v.object({ year: v.number(), term: semesterTerm })),
	handler: async (ctx) => {
		await requireRole(ctx, internalRoles);

		const now = Date.now();
		const past: SemesterRef[] = [];
		let before = now;
		while (past.length < MAX_SEMESTERS) {
			const event = await ctx.db
				.query("events")
				.withIndex("by_eventStart", (q) => q.lt("eventStart", before))
				.order("desc")
				.first();
			if (!event) break;
			const { semester, year } = getEventSemester(event.eventStart);
			const ref = { year, term: TERM_BY_SEMESTER[semester] };
			if (hasSemesterEnded(ref, now)) past.push(ref);
			before = eventSemesterRange(semester, year).start;
		}
		return past;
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
			finalizedByName: finalizer ? `${finalizer.firstName} ${finalizer.lastName}` : null,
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
		return url ? { name: semesterName(semester.term, semester.year), url } : null;
	},
});
