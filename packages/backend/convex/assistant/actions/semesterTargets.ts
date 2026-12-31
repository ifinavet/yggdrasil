import { formatSemesterName, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import { formatDay, SEMESTER_TERMS, type SemesterRef } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { getPlanRights } from "../../semesterPlanning/access";
import { findSemester } from "../../semesterPlanning/semesters/helper";
import { filterByName, requireMatch } from "./define";

const MAX_LISTED_COMPANIES = 30;

export const PLAN_PATH = "/semesterplan";
export const buildApplicationPath = (applicationId: Id<"companyApplications">) =>
	`${PLAN_PATH}/soknad/${applicationId}`;

export const LOST_OFFER_NOTICE = "Lenken bedriften har fått, slutter å virke for godt";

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

type ApplicationCandidate = Readonly<{
	application: Doc<"companyApplications">;
	semester: Doc<"semesters">;
}>;

export function requireApplicationMatch(
	candidates: readonly ApplicationCandidate[],
	company: string,
): ApplicationCandidate {
	const names = [...new Set(candidates.map(({ application }) => application.registry.name))];
	return requireMatch(
		filterByName(candidates, ({ application }) => [application.registry.name], company),
		({ application, semester }) =>
			[
				application.registry.name,
				formatSemesterName(semester.term, semester.year),
				STATUS_LABELS[application.status],
			].join(", "),
		`Fant ikke søknaden. Disse har søkt: ${names.slice(0, MAX_LISTED_COMPANIES).join(", ") || "ingen"}.`,
	);
}
