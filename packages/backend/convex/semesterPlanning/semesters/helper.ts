import { buildTermsPath } from "@workspace/shared/semester/application";
import {
	buildSemesterSortKey,
	getDayTerm,
	getOsloDay,
	getSemesterPeriod,
	hasSemesterEnded,
	listPresentationDays,
	type SemesterRef,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { getHuginOrigin } from "../../lib/origins";

export function buildTermsLink(semester: Doc<"semesters">): string | undefined {
	if (semester.termsFileId) {
		return new URL(buildTermsPath(semester._id), getHuginOrigin()).toString();
	}
	return semester.termsUrl;
}

export function requireEditableSemester(semester: Doc<"semesters">): void {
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

export function isAcceptingApplications(semester: Doc<"semesters">, today: string): boolean {
	const isClosedByDeadline =
		semester.hardDeadline === true &&
		semester.applicationDeadline !== undefined &&
		today > semester.applicationDeadline;
	return semester.status === "open" && !isClosedByDeadline;
}

export async function loadLatestSettings(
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
	const latest = [...newest].sort((a, b) => buildSemesterSortKey(b) - buildSemesterSortKey(a))[0];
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

const DELETE_LIMIT = 500;

export async function takeAll<T>(rows: { take: (n: number) => Promise<T[]> }): Promise<T[]> {
	const semesterRows = await rows.take(DELETE_LIMIT + 1);
	if (semesterRows.length > DELETE_LIMIT) {
		throw new ConvexError("Semesteret er for stort til å slettes herfra.");
	}
	return semesterRows;
}

export const listPendingApplications = (ctx: QueryCtx | MutationCtx, semesterId: Id<"semesters">) =>
	takeAll(
		ctx.db
			.query("pendingCompanyApplications")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId)),
	);

export const SEMESTER_EVENTS_LIMIT = 500;

export async function listSemesterEvents(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"events">[]> {
	return await ctx.db
		.query("events")
		.withIndex("by_semesterId_and_eventStart", (q) => q.eq("semesterId", semesterId))
		.take(SEMESTER_EVENTS_LIMIT);
}

export async function insertSemesterDates(
	ctx: MutationCtx,
	semesterId: Id<"semesters">,
	ref: SemesterRef,
): Promise<void> {
	const { firstDate, lastDate } = getSemesterPeriod(ref);
	await Promise.all(
		listPresentationDays(firstDate, lastDate).map((date) =>
			ctx.db.insert("semesterDates", { semesterId, date }),
		),
	);
}

export async function insertDraftSemester(
	ctx: MutationCtx,
	{ year, term }: SemesterRef,
): Promise<Id<"semesters">> {
	const semesterId = await ctx.db.insert("semesters", {
		year,
		term,
		status: "draft",
		...(await loadLatestSettings(ctx)),
	});
	await insertSemesterDates(ctx, semesterId, { year, term });
	return semesterId;
}

export async function resolveEventSemester(
	ctx: MutationCtx,
	eventStart: number,
): Promise<Id<"semesters">> {
	return await findOrInsertSemester(ctx, getDayTerm(getOsloDay(eventStart)));
}

export async function findOrInsertSemester(
	ctx: MutationCtx,
	ref: SemesterRef,
): Promise<Id<"semesters">> {
	const existing = await findSemester(ctx, ref.year, ref.term);
	if (existing) return existing._id;
	if (hasSemesterEnded(ref, Date.now())) {
		return ctx.db.insert("semesters", { ...ref, status: "closed" });
	}
	return insertDraftSemester(ctx, ref);
}
