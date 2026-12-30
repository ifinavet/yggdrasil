import { formatSemesterName } from "@workspace/shared/semester/labels";
import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import { formatDay, SEMESTER_TERMS, type SemesterRef } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { getPlanRights } from "../../semesterPlanning/access";
import { findSemester } from "../../semesterPlanning/semesters/helper";

export const PLAN_PATH = "/semesterplan";

export const canPlanSemesters = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await getPlanRights(ctx, userId)).canPlan;

export const semesterTarget = {
	year: z
		.number()
		.int()
		.min(MIN_SEMESTER_YEAR)
		.max(MAX_SEMESTER_YEAR)
		.describe("Året semesteret er i."),
	term: z.enum(SEMESTER_TERMS).describe("spring = våren, autumn = høsten."),
};

export const formatSemester = ({ term, year }: SemesterRef) =>
	formatSemesterName(term, year, { inSentence: true });

export const formatLongDay = (date?: string) => date && formatDay(date, "long");

export async function requireNamedSemester(ctx: QueryCtx, { year, term }: SemesterRef) {
	const semester = await findSemester(ctx, year, term);
	if (!semester) throw new ConvexError(`${formatSemesterName(term, year)} finnes ikke i Bifrost.`);
	return semester;
}
