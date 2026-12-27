import { termsPath } from "@workspace/shared/semester/application";
import {
	hasSemesterEnded,
	osloDateTimeToEpoch,
	osloToday,
	type SemesterRef,
	semesterSortKey,
	termOfDay,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { huginOrigin } from "../../lib/origins";

export function termsLink(semester: Doc<"semesters">): string | undefined {
	if (semester.termsFileId) {
		return new URL(termsPath(semester._id), huginOrigin()).toString();
	}
	return semester.termsUrl;
}

export function refuseIfSemesterClosed(semester: Doc<"semesters">): void {
	if (semester.status === "closed") {
		throw new ConvexError("Semesteret er stengt og kan ikke endres.");
	}
}

export async function requireSemester(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"semesters">> {
	const semester = await ctx.db.get(semesterId);
	if (!semester) throw new ConvexError("Semesteret ble ikke funnet.");
	return semester;
}

export async function listSemesterDates(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"semesterDates">[]> {
	return await ctx.db
		.query("semesterDates")
		.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semesterId))
		.collect();
}

export async function findSemester(
	ctx: QueryCtx | MutationCtx,
	year: number,
	term: Doc<"semesters">["term"],
): Promise<Doc<"semesters"> | null> {
	return await ctx.db
		.query("semesters")
		.withIndex("by_year_and_term", (q) => q.eq("year", year).eq("term", term))
		.first();
}

export function acceptsApplications(semester: Doc<"semesters">, today: string): boolean {
	const deadlinePassed =
		semester.hardDeadline === true &&
		semester.applicationDeadline !== undefined &&
		today > semester.applicationDeadline;
	return semester.status === "open" && !deadlinePassed;
}

export async function settingsFromLatestSemester(
	ctx: MutationCtx,
): Promise<
	Pick<
		Doc<"semesters">,
		| "infoText"
		| "termsUrl"
		| "termsFileId"
		| "hardDeadline"
		| "defaultEventStartTime"
		| "confirmEmailSubject"
		| "confirmEmailText"
	>
> {
	const newest = await ctx.db
		.query("semesters")
		.withIndex("by_year_and_term")
		.order("desc")
		.take(3);
	const latest = newest.sort((a, b) => semesterSortKey(b) - semesterSortKey(a))[0];
	if (!latest) return {};

	return {
		...(latest.infoText !== undefined ? { infoText: latest.infoText } : {}),
		...(latest.termsUrl !== undefined ? { termsUrl: latest.termsUrl } : {}),
		...(latest.termsFileId !== undefined ? { termsFileId: latest.termsFileId } : {}),
		...(latest.hardDeadline !== undefined ? { hardDeadline: latest.hardDeadline } : {}),
		...(latest.defaultEventStartTime !== undefined
			? { defaultEventStartTime: latest.defaultEventStartTime }
			: {}),
		...(latest.confirmEmailSubject !== undefined
			? { confirmEmailSubject: latest.confirmEmailSubject }
			: {}),
		...(latest.confirmEmailText !== undefined ? { confirmEmailText: latest.confirmEmailText } : {}),
	};
}

export const SEMESTER_EVENTS_LIMIT = 500;

export async function eventsInSemesterRange(
	ctx: QueryCtx | MutationCtx,
	semester: Pick<Doc<"semesters">, "firstDate" | "lastDate">,
): Promise<Doc<"events">[]> {
	const { firstDate, lastDate } = semester;
	if (!firstDate || !lastDate) return [];
	return ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) =>
			q
				.gte("eventStart", osloDateTimeToEpoch(firstDate, "00:00"))
				.lte("eventStart", osloDateTimeToEpoch(lastDate, "23:59")),
		)
		.take(SEMESTER_EVENTS_LIMIT);
}

export async function eventsInSemester(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"events">[]> {
	return await ctx.db
		.query("events")
		.withIndex("by_semesterId_and_eventStart", (q) => q.eq("semesterId", semesterId))
		.take(SEMESTER_EVENTS_LIMIT);
}

export async function insertDraftSemester(
	ctx: MutationCtx,
	{ year, term }: SemesterRef,
): Promise<Id<"semesters">> {
	return ctx.db.insert("semesters", {
		year,
		term,
		status: "draft",
		...(await settingsFromLatestSemester(ctx)),
	});
}

export async function semesterForEvent(
	ctx: MutationCtx,
	eventStart: number,
): Promise<Id<"semesters">> {
	const ref = termOfDay(osloToday(eventStart));
	const existing = await findSemester(ctx, ref.year, ref.term);
	if (existing) return existing._id;
	if (hasSemesterEnded(ref, Date.now())) {
		return ctx.db.insert("semesters", { ...ref, status: "closed" });
	}
	return insertDraftSemester(ctx, ref);
}
